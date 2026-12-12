/**
 * The compiler: turns map source files (YAML, possibly many) into one compiled map.
 *
 * This module is pure: it receives a function that reads a file and a function that parses
 * YAML. It touches no disk and no network itself, so tests can feed it files from memory.
 */
import {
  type BarPart,
  BLOCK_KINDS,
  type BlockKind,
  buildIndex,
  buildLinks,
  type CompiledMap,
  type Field,
  computeLayout,
  type KindDef,
  type LinkKindDef,
  type LayoutHints,
  layoutToJson,
  type MapLink,
  type MapNode,
  type Problem,
  siblingLinks,
  type Owner,
  type PerspectiveDef,
  type Stat,
  type StepBlock,
  type TagDef,
  TONES,
  tagsOf,
  type Tone,
  mergeOverrides,
  normalizeTag,
  resolveConfig,
  validateMap,
  ARROW_MODES,
  type ArrowMode,
  isArrowMode,
  isReachDirection,
  REACH_DIRECTIONS,
  type ReachDef,
  type RuleDef,
} from "../../pplot/src/core/index";
import { sourceFieldNames } from "./schema";

/** A problem found while compiling. `file` says which source file it is about, when known. */
export interface SourceProblem {
  severity: "error" | "warning";
  code: string;
  message: string;
  file?: string;
}

/** What the compiler needs from the outside world. */
export interface CompilerHost {
  /** Returns the text of a file, or null when it does not exist. Paths use "/" and are relative to the root folder. */
  read(path: string): string | null;
  /** Parses YAML text. Throws on a syntax error. */
  parseYaml(text: string): unknown;
}

export interface CompileOptions {
  /** Compute the layout and store it in the result. Default true. */
  layout?: boolean;
  /** Viewer settings from outside the map source. They win over `config` in the root file. */
  config?: unknown;
}

export interface CompileResult {
  /** The compiled map, or null when there were errors. */
  map: CompiledMap | null;
  problems: SourceProblem[];
  /**
   * How many findings break a rule with `severity: error`. They are warnings in `problems`
   * and the map is still compiled, so that the breaks can be seen; the command line fails.
   */
  brokenRequired: number;
  /** The source files that were read, in reading order. */
  files: string[];
}

const SUPPORTED_FORMAT = 1;
const ID_SEGMENT = /^[A-Za-z0-9_.-]+$/;
/** Node fields that are copied from the source as they are, after a type check. */
const TEXT_FIELDS = [
  "label",
  "kind",
  "subtitle",
  "badge",
  "summary",
  "doc",
  "url",
  "icon",
  "lane",
] as const;
/** A guard against include chains that never end. */
const MAX_FILES = 2000;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Reads the `fields` of a node. Three ways of writing are accepted:
 * a mapping (`{ id: uuid, total: decimal }`), a list of text (`["id: uuid", "total"]`), and
 * a list of mappings (`[{ name: id, type: uuid }]`). Returns null when it is none of them.
 */
function readFields(source: unknown): Field[] | null {
  const text = (value: unknown): string | undefined =>
    typeof value === "string" || typeof value === "number" || typeof value === "boolean"
      ? String(value)
      : undefined;
  const entries: Array<[unknown, unknown]> = [];
  if (Array.isArray(source)) {
    for (const item of source) {
      if (isObject(item)) entries.push([item.name, item.type]);
      else if (typeof item === "string") {
        const cut = item.indexOf(":");
        entries.push(cut < 0 ? [item, undefined] : [item.slice(0, cut), item.slice(cut + 1)]);
      }
    }
  } else if (isObject(source)) {
    entries.push(...Object.entries(source));
  } else {
    return null;
  }
  const fields: Field[] = [];
  for (const [rawName, rawType] of entries) {
    const name = text(rawName)?.trim();
    if (!name) continue;
    const type = text(rawType)?.trim();
    fields.push(type ? { name, type } : { name });
  }
  return fields;
}

/** Joins a mount point and a local path into a full id. */
function join(mount: string, local: string): string {
  return mount === "" ? local : `${mount}/${local}`;
}

/** Folder part of a file path ("services/a.yaml" gives "services"; "a.yaml" gives ""). */
function folderOf(path: string): string {
  const cut = path.lastIndexOf("/");
  return cut < 0 ? "" : path.slice(0, cut);
}

/**
 * Resolves `relative` against `folder` and normalises "." and "..".
 * Returns null when the result would leave the root folder.
 */
function resolvePath(folder: string, relative: string): string | null {
  if (relative.startsWith("/") || relative.includes("\\") || relative.includes("\0")) return null;
  const parts = folder === "" ? [] : folder.split("/");
  for (const segment of relative.split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      if (parts.length === 0) return null; // would leave the root folder
      parts.pop();
    } else {
      parts.push(segment);
    }
  }
  return parts.join("/");
}

/**
 * Compiles the map whose root file is `rootFile`.
 *
 * How ids work: a node's id in a source file is local. Its full id is the path of local ids
 * from the top. A file that is included `under` a node adds its nodes below that node.
 * A reference in a link (and in `under`) without a leading "/" is relative to the node the
 * file is mounted under; with a leading "/" it is counted from the top.
 */
export function compileMap(
  rootFile: string,
  host: CompilerHost,
  options: CompileOptions = {},
): CompileResult {
  const problems: SourceProblem[] = [];
  const files: string[] = [];
  const nodes: MapNode[] = [];
  const links: MapLink[] = [];
  const kinds: Record<string, KindDef> = {};
  /** The styles of link kinds, from every file. They are checked when the map is validated. */
  const linkKinds: Record<string, LinkKindDef> = {};
  /** For each node id and kind name, the file that declared it, to report duplicates well. */
  const nodeFile = new Map<string, string>();
  const kindFile = new Map<string, string>();
  /** For each link, the file it came from, to attach validation problems to a file. */
  const linkFile: string[] = [];
  /** Mount points whose existence is checked once all files are read. */
  const mounts: Array<{ id: string; file: string }> = [];
  let title: string | undefined;
  /** The arrow mode the map starts with, from the root file. */
  let arrows: ArrowMode | undefined;
  /** The perspectives in the order they were written. */
  const perspectives: PerspectiveDef[] = [];
  const rules: RuleDef[] = [];
  /** Declared tags by full id, in the order they were first declared. */
  const declaredTags = new Map<string, TagDef>();
  /** The `config` of the root file, as written. It is checked when the map is validated. */
  let rootConfig: unknown;

  const error = (file: string, code: string, message: string) =>
    problems.push({ severity: "error", code, message, file });
  const warning = (file: string, code: string, message: string) =>
    problems.push({ severity: "warning", code, message, file });

  /** The fields the format has at each place: the property lists of the source schema. */
  const knownFields = sourceFieldNames();
  /**
   * Warns about every field the format does not have. Such a field is ignored; most often it
   * is a misspelt one (`retuns`), and the author would not notice it otherwise.
   */
  const warnUnknown = (
    file: string,
    place: keyof typeof knownFields,
    source: Record<string, unknown>,
    what: string,
  ) => {
    for (const name of Object.keys(source)) {
      if (!knownFields[place].has(name)) {
        warning(file, "unknown-field", `${what} has an unknown field "${name}". It is ignored.`);
      }
    }
  };

  /** Turns a reference from a source file into a full id. */
  const resolveRef = (ref: string, mount: string): string => {
    if (ref.startsWith("/")) return ref.slice(1);
    return join(mount, ref);
  };

  /** Copies of other nodes (`instanceOf`), filled in from their originals once all files are read. */
  const instances: MapNode[] = [];

  function addNode(source: unknown, parentId: string, file: string, mount: string): void {
    if (!isObject(source)) {
      error(file, "bad-node", `A node under "${parentId || "the top"}" is not a mapping.`);
      return;
    }
    const local = source.id;
    if (typeof local !== "string" || !ID_SEGMENT.test(local)) {
      error(
        file,
        "bad-id",
        `Node id ${JSON.stringify(local)} under "${parentId || "the top"}" is not valid. Use letters, digits, "_", "." and "-".`,
      );
      return;
    }
    const id = join(parentId, local);
    warnUnknown(file, "node", source, `Node "${id}"`);
    const earlier = nodeFile.get(id);
    if (earlier !== undefined) {
      error(file, "duplicate-id", `Node "${id}" is declared twice (also in ${earlier}).`);
      return;
    }
    nodeFile.set(id, file);

    const node: MapNode = { id };
    if (parentId !== "") node.parentId = parentId;
    for (const field of TEXT_FIELDS) {
      const value = source[field];
      if (value === undefined || value === null) continue;
      if (typeof value === "string") node[field] = value;
      else if (typeof value === "number" || typeof value === "boolean") node[field] = String(value);
      else
        warning(file, "bad-field", `Field "${field}" of node "${id}" must be text. It is ignored.`);
    }
    if (source.weight !== undefined) {
      if (typeof source.weight === "number") node.weight = source.weight;
      else
        warning(
          file,
          "bad-field",
          `Field "weight" of node "${id}" must be a number. It is ignored.`,
        );
    }
    const nodeTags = tagsOf(source);
    if (nodeTags.length > 0) node.tags = nodeTags;
    if (typeof source.badgeTone === "string" && TONES.has(source.badgeTone)) {
      node.badgeTone = source.badgeTone as Tone;
    }
    if (Array.isArray(source.bar)) {
      // A part may be written as a number, or as { value, tone }.
      const parts: BarPart[] = [];
      for (const part of source.bar) {
        const value = typeof part === "number" ? part : isObject(part) ? part.value : undefined;
        if (typeof value !== "number" || !(value > 0) || !Number.isFinite(value)) continue;
        const tone =
          isObject(part) && typeof part.tone === "string" && TONES.has(part.tone)
            ? (part.tone as Tone)
            : undefined;
        const entry: BarPart = tone ? { value, tone } : { value };
        if (isObject(part) && typeof part.label === "string" && part.label !== "") {
          entry.label = part.label;
        }
        parts.push(entry);
      }
      if (parts.length > 0) node.bar = parts;
    } else if (source.bar !== undefined && source.bar !== null) {
      warning(file, "bad-field", `Field "bar" of node "${id}" must be a list. It is ignored.`);
    }
    if (typeof source.status === "string") node.status = source.status;
    else if (source.status !== undefined && source.status !== null)
      warning(file, "bad-field", `Field "status" of node "${id}" must be text. It is ignored.`);
    if (source.owner !== undefined && source.owner !== null) {
      // An owner is written as a name, or as a mapping with name, initials and url.
      const written = isObject(source.owner) ? source.owner : { name: source.owner };
      if (typeof written.name === "string" && written.name.trim() !== "") {
        const owner: Owner = { name: written.name.trim() };
        if (typeof written.initials === "string") owner.initials = written.initials;
        if (typeof written.url === "string") owner.url = written.url;
        node.owner = owner;
      } else {
        warning(
          file,
          "bad-field",
          `Field "owner" of node "${id}" must be a name, or a mapping with a "name". It is ignored.`,
        );
      }
    }
    if (isObject(source.stats)) {
      // Written as a mapping: { endpoints: 12, owner: team-a }.
      const stats: Stat[] = [];
      for (const [label, value] of Object.entries(source.stats)) {
        if (typeof value === "string" || typeof value === "number") stats.push({ label, value });
      }
      if (stats.length > 0) node.stats = stats;
    } else if (source.stats !== undefined && source.stats !== null) {
      warning(file, "bad-field", `Field "stats" of node "${id}" must be a mapping. It is ignored.`);
    }
    if (source.fields !== undefined && source.fields !== null) {
      const fields = readFields(source.fields);
      if (fields === null)
        warning(
          file,
          "bad-field",
          `Field "fields" of node "${id}" must be a list or a mapping. It is ignored.`,
        );
      else if (fields.length > 0) node.fields = fields;
    }
    if (isObject(source.meta)) node.meta = source.meta;
    // A reference, like a link end: relative to the file's mount point, or "/" from the top.
    if (typeof source.instanceOf === "string" && source.instanceOf.trim() !== "") {
      node.instanceOf = resolveRef(source.instanceOf.trim(), mount);
      instances.push(node);
    } else if (source.instanceOf !== undefined && source.instanceOf !== null) {
      warning(
        file,
        "bad-field",
        `Field "instanceOf" of node "${id}" must be a node id. It is ignored.`,
      );
    }
    if (isObject(source.layout)) {
      const hints: LayoutHints = {};
      const { strategy, direction, columns, lanes } = source.layout;
      if (Array.isArray(lanes)) {
        hints.lanes = lanes
          .filter((lane) => typeof lane === "string" || typeof lane === "number")
          .map(String);
      }
      if (typeof strategy === "string") hints.strategy = strategy;
      if (direction === "right" || direction === "down" || direction === "up") {
        hints.direction = direction;
      }
      if (source.layout.flow === "forward") hints.flow = "forward";
      if (typeof columns === "number") hints.columns = columns;
      node.layout = hints;
    }
    nodes.push(node);

    if (source.children === undefined || source.children === null) return;
    if (!Array.isArray(source.children)) {
      error(file, "bad-node", `"children" of node "${id}" must be a list.`);
      return;
    }
    for (const child of source.children) addNode(child, id, file, mount);
  }

  function addLink(
    source: unknown,
    position: number,
    mount: string,
    file: string,
    asStep?: { tag: string; number: number },
  ): void {
    if (!isObject(source) || typeof source.from !== "string" || typeof source.to !== "string") {
      error(file, "bad-link", `Link ${position + 1} in ${file} needs a "from" and a "to".`);
      return;
    }
    warnUnknown(
      file,
      "link",
      source,
      asStep
        ? `Step ${asStep.number} of the tag "${asStep.tag}"`
        : `Link ${position + 1} in ${file}`,
    );
    const link: MapLink = {
      from: resolveRef(source.from, mount),
      to: resolveRef(source.to, mount),
    };
    for (const field of ["kind", "label", "protocol", "description"] as const) {
      if (typeof source[field] === "string") link[field] = source[field];
    }
    // The condition, the event and the action may be written as numbers ("when: 3").
    for (const field of ["when", "event", "action", "fromEnd", "toEnd"] as const) {
      const value = source[field];
      if (typeof value === "string" || typeof value === "number") {
        if (String(value).trim() !== "") link[field] = String(value).trim();
      } else if (value !== undefined && value !== null) {
        warning(
          file,
          "bad-field",
          `Field "${field}" of link ${position + 1} in ${file} must be text. It is ignored.`,
        );
      }
    }
    if (typeof source.weight === "number") link.weight = source.weight;
    // `returns: true` asks for a return arrow without a caption.
    if (typeof source.returns === "string" || typeof source.returns === "number") {
      link.returns = String(source.returns);
    } else if (source.returns === true) {
      link.returns = "";
    } else if (
      source.returns !== undefined &&
      source.returns !== null &&
      source.returns !== false
    ) {
      warning(
        file,
        "bad-field",
        `Field "returns" of link ${position + 1} in ${file} must be text or true. It is ignored.`,
      );
    }
    if (source.async === true) link.async = true;
    else if (source.async !== undefined && source.async !== null && source.async !== false) {
      warning(
        file,
        "bad-field",
        `Field "async" of link ${position + 1} in ${file} must be true or false. It is ignored.`,
      );
    }
    if (source.payload !== undefined && source.payload !== null) link.payload = source.payload;
    if (isObject(source.meta)) link.meta = source.meta;
    const linkTags = tagsOf(source);
    // A link written as a step of a tag carries that tag and its place in the order.
    if (asStep && !linkTags.includes(asStep.tag)) linkTags.push(asStep.tag);
    if (linkTags.length > 0) link.tags = linkTags;
    const step = source.step ?? asStep?.number;
    if (step !== undefined) {
      if (typeof step === "number" && Number.isFinite(step) && step > 0) link.step = step;
      else
        warning(
          file,
          "bad-field",
          `Field "step" of link ${position + 1} in ${file} must be a number above 0. It is ignored.`,
        );
    }
    links.push(link);
    linkFile.push(file);
  }

  /**
   * Adds a perspective. In the source, link kinds are written as `hide` or `only`, and
   * `focus` is a node reference that follows the mount point of its file.
   */
  /**
   * Reads one rule. Its node references follow the mount point of the file, like the ends
   * of a link. What the rule checks is read by the validation, which reports a rule that
   * cannot be used.
   */
  function addRule(source: unknown, mount: string, file: string): void {
    if (!isObject(source) || typeof source.id !== "string" || !ID_SEGMENT.test(source.id)) {
      error(
        file,
        "bad-rule",
        `A rule in ${file} needs an "id" of letters, digits, "_", "." and "-".`,
      );
      return;
    }
    const id = source.id;
    warnUnknown(file, "rule", source, `The rule "${id}"`);
    const ref = (value: unknown): unknown =>
      typeof value === "string" ? resolveRef(value, mount) : value;
    /** A selector with its node references resolved. Other values pass as they are. */
    const selector = (written: unknown): unknown => {
      if (!isObject(written)) return written;
      warnUnknown(file, "selector", written, `A selector of the rule "${id}"`);
      const copy: Record<string, unknown> = { ...written };
      if (Array.isArray(copy.id)) copy.id = copy.id.map(ref);
      else if (copy.id !== undefined) copy.id = ref(copy.id);
      if (copy.not !== undefined) copy.not = selector(copy.not);
      return copy;
    };
    const def: Record<string, unknown> = { ...source };
    if (isObject(source.deny)) {
      const deny: Record<string, unknown> = { ...source.deny };
      if (deny.from !== undefined) deny.from = selector(deny.from);
      if (deny.to !== undefined) deny.to = selector(deny.to);
      def.deny = deny;
    }
    if (Array.isArray(source.layers)) def.layers = source.layers.map(selector);
    if (source.cycles !== undefined) def.cycles = ref(source.cycles);
    if (source.within !== undefined) def.within = ref(source.within);
    rules.push(def as unknown as RuleDef);
  }

  function addPerspective(source: unknown, mount: string, file: string): void {
    if (!isObject(source) || typeof source.id !== "string" || !ID_SEGMENT.test(source.id)) {
      error(
        file,
        "bad-perspective",
        `A perspective in ${file} needs an "id" of letters, digits, "_", "." and "-".`,
      );
      return;
    }
    const id = source.id;
    warnUnknown(file, "perspective", source, `The perspective "${id}"`);
    if (perspectives.some((earlier) => earlier.id === id)) {
      warning(
        file,
        "duplicate-perspective",
        `The perspective "${id}" is written more than once. The first one is used.`,
      );
      return;
    }
    const def: PerspectiveDef = { id };
    if (typeof source.label === "string") def.label = source.label;
    if (typeof source.description === "string") def.description = source.description;
    const tags = tagsOf(source);
    if (tags.length > 0) def.tags = tags;
    /** A list of link kinds. Null stands for "no kind" and is stored as "". */
    const kinds = (value: unknown): string[] | undefined =>
      Array.isArray(value)
        ? value
            .filter((kind) => typeof kind === "string" || kind === null)
            .map((kind) => (kind === null ? "" : (kind as string)))
        : undefined;
    for (const [written, stored] of [
      ["hide", "hiddenKinds"],
      ["only", "onlyKinds"],
    ] as const) {
      const list = kinds(source[written]);
      if (list) def[stored] = list;
      else if (source[written] !== undefined && source[written] !== null)
        warning(
          file,
          "bad-field",
          `Field "${written}" of the perspective "${id}" must be a list of link kinds. It is ignored.`,
        );
    }
    if (typeof source.focus === "string") def.focus = resolveRef(source.focus, mount);
    // The container whose lanes open as paths: a node reference, like `focus`.
    if (typeof source.paths === "string") def.paths = resolveRef(source.paths, mount);
    else if (source.paths !== undefined && source.paths !== null) {
      warning(
        file,
        "bad-field",
        `Field "paths" of the perspective "${id}" must be the id of a container with lanes. It is ignored.`,
      );
    }
    // The container whose children open as a matrix: a node reference, like `focus`.
    if (typeof source.matrix === "string") def.matrix = resolveRef(source.matrix, mount);
    else if (source.matrix !== undefined && source.matrix !== null) {
      warning(
        file,
        "bad-field",
        `Field "matrix" of the perspective "${id}" must be the id of a container. It is ignored.`,
      );
    }
    // A question about the links of one node: its node references are resolved like `focus`.
    if (isObject(source.reach) && typeof source.reach.node === "string") {
      const written = source.reach;
      const reach: ReachDef = { node: resolveRef(written.node as string, mount) };
      if (typeof written.to === "string") reach.to = resolveRef(written.to, mount);
      if (isReachDirection(written.direction)) reach.direction = written.direction;
      else if (written.direction !== undefined && written.direction !== null) {
        warning(
          file,
          "bad-field",
          `Field "direction" of "reach" of the perspective "${id}" must be one of: ${REACH_DIRECTIONS.join(", ")}. Both ways are used.`,
        );
      }
      if (typeof written.depth === "number" && written.depth >= 1) {
        reach.depth = Math.floor(written.depth);
      } else if (written.depth !== undefined && written.depth !== null) {
        warning(
          file,
          "bad-field",
          `Field "depth" of "reach" of the perspective "${id}" must be a whole number from 1. Any distance is used.`,
        );
      }
      def.reach = reach;
    } else if (source.reach !== undefined && source.reach !== null) {
      warning(
        file,
        "bad-field",
        `Field "reach" of the perspective "${id}" must be written as { node: <id> }. It is ignored.`,
      );
    }
    // The conditions in focus are written as `when`, like the field of a link.
    if (Array.isArray(source.when)) {
      const conditions = source.when
        .filter((entry) => typeof entry === "string" || typeof entry === "number")
        .map((entry) => String(entry).trim())
        .filter(Boolean);
      if (conditions.length > 0) def.conditions = conditions;
    } else if (source.when !== undefined && source.when !== null) {
      warning(
        file,
        "bad-field",
        `Field "when" of the perspective "${id}" must be a list of conditions. It is ignored.`,
      );
    }
    // The rules in focus, by id.
    if (Array.isArray(source.rules)) {
      const chosen = source.rules.filter((entry) => typeof entry === "string" && entry !== "");
      if (chosen.length > 0) def.rules = chosen as string[];
    } else if (source.rules !== undefined && source.rules !== null) {
      warning(
        file,
        "bad-field",
        `Field "rules" of the perspective "${id}" must be a list of rule ids. It is ignored.`,
      );
    }
    if (source.sequence === true) def.sequence = true;
    if (isArrowMode(source.arrows)) def.arrows = source.arrows;
    else if (source.arrows !== undefined && source.arrows !== null) {
      warning(
        file,
        "bad-field",
        `Field "arrows" of the perspective "${id}" must be one of: ${ARROW_MODES.join(", ")}. It is ignored.`,
      );
    }
    perspectives.push(def);
  }

  /**
   * Adds the steps of a scenario, in order, and returns the next free step number.
   *
   * A step is a link, or a block: `{ block: loop, label, steps: [...] }` or
   * `{ block: alternative, branches: [{ label, steps: [...] }, ...] }`. The steps inside a
   * block are numbered on, in the written order. The block itself is added to `blocks`
   * with the range of numbers it covers; an outer block comes before the blocks inside it.
   */
  function addSteps(
    list: readonly unknown[],
    next: number,
    scenario: { tag: string; mount: string; file: string; blocks: StepBlock[] },
  ): number {
    const { tag, mount, file } = scenario;
    for (const entry of list) {
      if (!isObject(entry) || entry.block === undefined) {
        addLink(entry, next - 1, mount, file, { tag, number: next });
        next++;
        continue;
      }
      if (typeof entry.block !== "string" || !BLOCK_KINDS.has(entry.block)) {
        const known = [...BLOCK_KINDS].join(", ");
        error(file, "bad-tag", `A block in the tag "${tag}" must be one of: ${known}.`);
        continue;
      }
      const hasSteps = Array.isArray(entry.steps);
      const hasBranches = Array.isArray(entry.branches);
      if (hasSteps === hasBranches) {
        error(file, "bad-tag", `A block in the tag "${tag}" needs either "steps" or "branches".`);
        continue;
      }
      warnUnknown(file, "block", entry, `A block in the tag "${tag}"`);
      const block: StepBlock = { kind: entry.block as BlockKind, first: next, last: next };
      if (typeof entry.label === "string" && entry.label !== "") block.label = entry.label;
      // Added before the blocks inside it, so that outer blocks come first.
      scenario.blocks.push(block);
      if (hasSteps) {
        next = addSteps(entry.steps as unknown[], next, scenario);
      } else {
        block.branches = [];
        for (const branch of entry.branches as unknown[]) {
          // A branch is a list of steps, or `{ label, steps }`.
          const steps = Array.isArray(branch) ? branch : isObject(branch) ? branch.steps : null;
          if (!Array.isArray(steps)) {
            error(file, "bad-tag", `A branch in the tag "${tag}" must be a list of steps.`);
            continue;
          }
          const start: { first: number; label?: string } = { first: next };
          if (isObject(branch) && typeof branch.label === "string" && branch.label !== "") {
            start.label = branch.label;
          }
          block.branches.push(start);
          next = addSteps(steps, next, scenario);
        }
      }
      block.last = next - 1;
      if (block.last < block.first) {
        // An empty block frames nothing: it is dropped with a warning.
        scenario.blocks.splice(scenario.blocks.indexOf(block), 1);
        warning(file, "bad-tag", `A block in the tag "${tag}" has no steps. It is ignored.`);
      }
    }
    return next;
  }

  /**
   * Adds a declared tag and the tags below it. A tag may list `steps`: links that are
   * written where the scenario is described. Each becomes an ordinary link with this tag
   * and a step number that follows the written order. Steps can be grouped in blocks
   * (`addSteps`), which the sequence view draws as frames.
   */
  function addTag(source: unknown, parent: string, mount: string, file: string): void {
    const local = isObject(source) ? normalizeTag(source.id) : "";
    if (!isObject(source) || local === "") {
      error(file, "bad-tag", `A tag in ${file} needs an "id".`);
      return;
    }
    const id = join(parent, local);
    warnUnknown(file, "tag", source, `The tag "${id}"`);
    if (declaredTags.has(id)) {
      warning(
        file,
        "duplicate-tag",
        `The tag "${id}" is declared more than once. The first one is used.`,
      );
    } else {
      const def: TagDef = { id };
      if (typeof source.label === "string") def.label = source.label;
      if (typeof source.description === "string") def.description = source.description;
      declaredTags.set(id, def);
    }
    if (Array.isArray(source.steps)) {
      const blocks: StepBlock[] = [];
      addSteps(source.steps, 1, { tag: id, mount, file, blocks });
      // A tag declared twice keeps its first declaration, and with it the first blocks.
      const def = declaredTags.get(id)!;
      if (blocks.length > 0 && def.blocks === undefined) def.blocks = blocks;
    } else if (source.steps !== undefined && source.steps !== null) {
      error(file, "bad-tag", `"steps" of the tag "${id}" must be a list of links.`);
    }
    if (Array.isArray(source.children)) {
      for (const child of source.children) addTag(child, id, mount, file);
    } else if (source.children !== undefined && source.children !== null) {
      error(file, "bad-tag", `"children" of the tag "${id}" must be a list.`);
    }
  }

  /** Files being read, to detect a file that includes itself through others. */
  const inProgress = new Set<string>();
  const done = new Set<string>();

  function loadFile(path: string, mount: string, includedFrom: string | null): void {
    if (inProgress.has(path)) {
      error(
        includedFrom ?? path,
        "include-cycle",
        `The file ${path} includes itself, directly or through other files.`,
      );
      return;
    }
    if (done.has(path)) {
      error(
        includedFrom ?? path,
        "duplicate-include",
        `The file ${path} is included more than once.`,
      );
      return;
    }
    if (files.length >= MAX_FILES) {
      error(includedFrom ?? path, "too-many-files", `More than ${MAX_FILES} files are included.`);
      return;
    }
    const text = host.read(path);
    if (text === null) {
      error(includedFrom ?? path, "missing-file", `The file ${path} does not exist.`);
      return;
    }
    files.push(path);
    let document: unknown;
    try {
      document = host.parseYaml(text);
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : String(cause);
      error(path, "bad-yaml", `The file ${path} is not valid YAML: ${reason}`);
      return;
    }
    if (!isObject(document)) {
      error(path, "bad-file", `The file ${path} must contain a mapping at the top.`);
      return;
    }
    if (document.pplot !== SUPPORTED_FORMAT) {
      error(
        path,
        "unsupported-format",
        `The file ${path} must start with "pplot: ${SUPPORTED_FORMAT}".`,
      );
      return;
    }
    inProgress.add(path);
    warnUnknown(path, "file", document, `The file ${path}`);

    if (includedFrom === null && typeof document.title === "string") title = document.title;
    if (document.arrows !== undefined && document.arrows !== null) {
      if (includedFrom !== null) {
        warning(
          path,
          "bad-arrows",
          `Only the root file may set "arrows". It is ignored in ${path}.`,
        );
      } else if (isArrowMode(document.arrows)) {
        arrows = document.arrows;
      } else {
        warning(
          path,
          "bad-arrows",
          `"arrows" must be one of: ${ARROW_MODES.join(", ")}. All arrows are drawn.`,
        );
      }
    }
    if (document.config !== undefined) {
      if (includedFrom === null) rootConfig = document.config;
      else
        problems.push({
          severity: "warning",
          code: "bad-config",
          message: `The file ${path} has a "config" section. Only the root file may have one; it is ignored.`,
          file: path,
        });
    }

    if (isObject(document.kinds)) {
      for (const [name, def] of Object.entries(document.kinds)) {
        const earlier = kindFile.get(name);
        if (earlier !== undefined) {
          error(path, "duplicate-kind", `Kind "${name}" is declared twice (also in ${earlier}).`);
        } else if (isObject(def)) {
          kindFile.set(name, path);
          // defineProperty stores the value under any name, including "__proto__", which a
          // plain assignment would treat as "set the prototype".
          Object.defineProperty(kinds, name, {
            value: def,
            enumerable: true,
            writable: true,
            configurable: true,
          });
        } else {
          error(path, "bad-kind", `Kind "${name}" in ${path} must be a mapping.`);
        }
      }
    }

    if (isObject(document.linkKinds)) {
      for (const [name, def] of Object.entries(document.linkKinds)) {
        if (Object.hasOwn(linkKinds, name)) {
          warning(
            path,
            "duplicate-kind",
            `The link kind "${name}" has a style twice. The first is used.`,
          );
          continue;
        }
        // As for kinds: defineProperty stores any name, "__proto__" included.
        Object.defineProperty(linkKinds, name, {
          value: def,
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
    } else if (document.linkKinds !== undefined && document.linkKinds !== null) {
      error(path, "bad-file", `"linkKinds" in ${path} must be a mapping.`);
    }

    if (Array.isArray(document.nodes)) {
      for (const node of document.nodes) addNode(node, mount, path, mount);
    } else if (document.nodes !== undefined && document.nodes !== null) {
      error(path, "bad-file", `"nodes" in ${path} must be a list.`);
    }

    if (Array.isArray(document.links)) {
      document.links.forEach((link, position) => {
        addLink(link, position, mount, path);
      });
    } else if (document.links !== undefined && document.links !== null) {
      error(path, "bad-file", `"links" in ${path} must be a list.`);
    }

    if (Array.isArray(document.perspectives)) {
      for (const perspective of document.perspectives) addPerspective(perspective, mount, path);
    } else if (document.perspectives !== undefined && document.perspectives !== null) {
      error(path, "bad-file", `"perspectives" in ${path} must be a list.`);
    }

    if (Array.isArray(document.rules)) {
      for (const rule of document.rules) addRule(rule, mount, path);
    } else if (document.rules !== undefined && document.rules !== null) {
      error(path, "bad-file", `"rules" in ${path} must be a list.`);
    }

    // Tags are one tree for the whole map: a file's mount point does not change their ids.
    // The links written as steps of a tag do follow the mount point, like all links.
    if (Array.isArray(document.tags)) {
      for (const tag of document.tags) addTag(tag, "", mount, path);
    } else if (document.tags !== undefined && document.tags !== null) {
      error(path, "bad-file", `"tags" in ${path} must be a list.`);
    }

    if (Array.isArray(document.include)) {
      for (const entry of document.include) {
        const file = isObject(entry) ? entry.file : entry;
        if (typeof file !== "string") {
          error(path, "bad-include", `An include in ${path} needs a "file".`);
          continue;
        }
        const target = resolvePath(folderOf(path), file);
        if (target === null) {
          error(
            path,
            "include-outside",
            `The include "${file}" in ${path} points outside the map's folder.`,
          );
          continue;
        }
        const under = isObject(entry) && typeof entry.under === "string" ? entry.under : null;
        const childMount = under === null ? mount : resolveRef(under, mount);
        if (childMount !== "") mounts.push({ id: childMount, file: path });
        loadFile(target, childMount, path);
      }
    } else if (document.include !== undefined && document.include !== null) {
      error(path, "bad-file", `"include" in ${path} must be a list.`);
    }

    inProgress.delete(path);
    done.add(path);
  }

  const root = resolvePath("", rootFile);
  if (root === null) {
    error(rootFile, "missing-file", `The root file ${rootFile} is not inside the map's folder.`);
    return { map: null, problems, files, brokenRequired: 0 };
  }
  loadFile(root, "", null);

  for (const mount of mounts) {
    if (!nodeFile.has(mount.id)) {
      error(
        mount.file,
        "missing-mount",
        `${mount.file} includes a file under "${mount.id}", but no such node exists.`,
      );
    }
  }

  // A copy takes from its original what it does not set itself. An unknown original is
  // reported by the validation below.
  const byId = new Map(nodes.map((node) => [node.id, node] as const));
  for (const copy of instances) {
    const original = byId.get(copy.instanceOf!);
    if (!original || original === copy) continue;
    copy.label ??= original.label ?? original.id.slice(original.id.lastIndexOf("/") + 1);
    for (const field of ["kind", "subtitle", "summary", "doc", "url", "owner"] as const) {
      if (copy[field] === undefined && original[field] !== undefined) {
        Object.assign(copy, { [field]: original[field] });
      }
    }
  }

  const draft: CompiledMap = { version: 1, nodes };
  if (title !== undefined) draft.title = title;
  if (arrows !== undefined) draft.arrows = arrows;
  if (links.length > 0) draft.links = links;
  if (Object.keys(kinds).length > 0) draft.kinds = kinds;
  if (Object.keys(linkKinds).length > 0) draft.linkKinds = linkKinds;
  if (declaredTags.size > 0) draft.tags = [...declaredTags.values()];
  if (perspectives.length > 0) draft.perspectives = perspectives;
  if (rules.length > 0) draft.rules = rules;
  // Settings: the root file's, then those given from outside. Unusable values are reported
  // here and left out of the result.
  for (const [source, given] of [
    [rootFile, rootConfig],
    ["the settings given to the compiler", options.config],
  ] as const) {
    for (const problem of resolveConfig(given).problems) {
      problems.push({
        severity: "warning",
        code: "bad-config",
        message: `${problem.message} (in ${source})`,
      });
    }
  }
  const config = mergeOverrides(rootConfig, options.config);
  if (Object.keys(config).length > 0) draft.config = config;

  // The same validation that the viewer runs. It catches unknown link ends, unknown kinds
  // and links that cannot be drawn. Its findings are attached to the source file when known.
  const validation = validateMap(draft);
  const requiredRules = new Set(
    rules.filter((rule) => rule.severity === "error").map((rule) => rule.id),
  );
  let brokenRequired = 0;
  for (const problem of validation.problems) {
    // A duplicate or malformed id was already reported above, with the file name.
    if (problem.code === "duplicate-id" || problem.code === "bad-id") continue;
    problems.push({ ...problem, file: fileOf(problem, nodeFile, linkFile) });
    if (problem.code === "rule-broken" && requiredRules.has(problem.ruleId ?? "")) {
      brokenRequired++;
    }
  }
  if (problems.some((p) => p.severity === "error") || !validation.ok) {
    return { map: null, problems, files, brokenRequired: 0 };
  }

  // YAML allows a value to refer to itself. Such data cannot be written as JSON.
  try {
    JSON.stringify(draft);
  } catch {
    problems.push({
      severity: "error",
      code: "bad-data",
      message:
        "The map contains data that refers to itself (a recursive YAML alias). It cannot be written as JSON.",
    });
    return { map: null, problems, files, brokenRequired: 0 };
  }

  if (options.layout !== false) {
    const index = buildIndex(draft);
    const table = buildLinks(index, draft);
    const { layout, problems: layoutProblems } = computeLayout(
      index,
      siblingLinks(index, table),
      resolveConfig(draft.config).config.layout,
    );
    for (const problem of layoutProblems)
      problems.push({ ...problem, file: fileOf(problem, nodeFile, linkFile) });
    draft.layout = layoutToJson(index, layout);
  }
  return { map: draft, problems, files, brokenRequired };
}

function fileOf(
  problem: Problem,
  nodeFile: Map<string, string>,
  linkFile: string[],
): string | undefined {
  if (problem.nodeId !== undefined) return nodeFile.get(problem.nodeId);
  if (problem.linkIndex !== undefined) return linkFile[problem.linkIndex];
  return undefined;
}

/** One line per problem, for a terminal. */
export function formatProblems(problems: SourceProblem[]): string {
  return problems
    .map(
      (p) =>
        `${p.severity === "error" ? "error" : "warning"}: ${p.file ? `${p.file}: ` : ""}${p.message} [${p.code}]`,
    )
    .join("\n");
}
