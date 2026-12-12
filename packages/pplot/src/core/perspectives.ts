/**
 * Perspectives: named ways to look at one map.
 *
 * A perspective is a preset that the author of a map writes: which tags are in focus, which
 * link kinds are shown, which arrows are drawn, where the view starts, and whether a
 * scenario opens as a sequence.
 * The reader picks one from a menu. A perspective changes only what is shown; the map, its
 * tree and its layout stay the same.
 */
import { ARROW_MODES, type ArrowMode, isArrowMode } from "./arrows";
import { type ReachSpec, readReach } from "./reach";
import { normalizeTag } from "./tags";
import type { NodeId, PerspectiveDef } from "./types";

/** A perspective with every field filled in and checked. */
export interface Perspective {
  id: string;
  /** The text in the menu: the written label, or the id. */
  label: string;
  description: string;
  /** The tags in focus, in their plain form. */
  tags: string[];
  /** The conditions in focus (see `MapLink.when`). */
  conditions: string[];
  /** The rules in focus, by id: the links that break them stay bright. */
  rules: string[];
  /** Link kinds to switch off. "" stands for links without a kind. Null when `onlyKinds` is used. */
  hiddenKinds: string[] | null;
  /** The only link kinds to show; all others are switched off. Null when not given. */
  onlyKinds: string[] | null;
  /** The node the view starts on, or null for the whole map. */
  focus: NodeId | null;
  /** True when the scenario in focus opens as a sequence. */
  sequence: boolean;
  /** Which arrows to draw, or null for the map's own mode. */
  arrows: ArrowMode | null;
  /** The container whose lanes open as paths, or null. */
  paths: NodeId | null;
  /** The question about the links of one node that the perspective asks, or null. */
  reach: ReachSpec | null;
  /** The container whose children open as a matrix of their links, or null. */
  matrix: NodeId | null;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The texts of a list, or null when the value is not a list. Other entries are dropped. */
function texts(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  return value.filter((entry): entry is string => typeof entry === "string");
}

/**
 * Reads the perspectives of a map. Nothing here throws: an entry that cannot be used is
 * reported and left out, and a field that cannot be used is reported and ignored.
 *
 * @param written The `perspectives` value of the map, as it is.
 * @param hasNode Says whether a node id exists in the map.
 */
export function readPerspectives(
  written: unknown,
  hasNode: (id: string) => boolean,
): { perspectives: Perspective[]; problems: string[] } {
  const perspectives: Perspective[] = [];
  const problems: string[] = [];
  if (written === undefined || written === null) return { perspectives, problems };
  if (!Array.isArray(written)) {
    problems.push('"perspectives" must be a list.');
    return { perspectives, problems };
  }
  const seen = new Set<string>();
  written.forEach((entry, position) => {
    const def = entry as PerspectiveDef;
    if (!isRecord(entry) || typeof def.id !== "string" || def.id.trim() === "") {
      problems.push(`Perspective ${position + 1} needs an "id". It is left out.`);
      return;
    }
    const id = def.id.trim();
    if (seen.has(id)) {
      problems.push(`The perspective "${id}" is written more than once. The first one is used.`);
      return;
    }
    seen.add(id);

    const tags = (texts(def.tags) ?? []).map(normalizeTag).filter((tag) => tag !== "");
    if (def.tags !== undefined && !Array.isArray(def.tags)) {
      problems.push(`"tags" of the perspective "${id}" must be a list. It is ignored.`);
    }
    const conditions = (texts(def.conditions) ?? []).map((text) => text.trim()).filter(Boolean);
    const rules = (texts(def.rules) ?? []).map((text) => text.trim()).filter(Boolean);
    for (const field of ["conditions", "rules", "hiddenKinds", "onlyKinds"] as const) {
      if (def[field] !== undefined && !Array.isArray(def[field])) {
        problems.push(`"${field}" of the perspective "${id}" must be a list. It is ignored.`);
      }
    }
    const onlyKinds = texts(def.onlyKinds);
    let hiddenKinds = texts(def.hiddenKinds);
    if (onlyKinds && hiddenKinds) {
      problems.push(
        `The perspective "${id}" has both "onlyKinds" and "hiddenKinds". "onlyKinds" is used.`,
      );
      hiddenKinds = null;
    }
    let focus: NodeId | null = null;
    if (typeof def.focus === "string" && hasNode(def.focus)) {
      focus = def.focus;
    } else if (def.focus !== undefined && def.focus !== null) {
      problems.push(
        `The perspective "${id}" starts on a node that does not exist. It starts on the whole map.`,
      );
    }
    let paths: NodeId | null = null;
    if (typeof def.paths === "string" && hasNode(def.paths)) {
      paths = def.paths;
    } else if (def.paths !== undefined && def.paths !== null) {
      problems.push(
        `The perspective "${id}" shows the paths of a node that does not exist. It is ignored.`,
      );
    }
    let matrix: NodeId | null = null;
    if (typeof def.matrix === "string" && hasNode(def.matrix)) {
      matrix = def.matrix;
    } else if (def.matrix !== undefined && def.matrix !== null) {
      problems.push(
        `The perspective "${id}" shows the matrix of a node that does not exist. It is ignored.`,
      );
    }
    const { reach, problem } = readReach(def.reach, hasNode);
    if (problem) problems.push(`The perspective "${id}": ${problem} It is ignored.`);
    let arrows: ArrowMode | null = null;
    if (isArrowMode(def.arrows)) {
      arrows = def.arrows;
    } else if (def.arrows !== undefined && def.arrows !== null) {
      problems.push(
        `"arrows" of the perspective "${id}" must be one of: ${ARROW_MODES.join(", ")}. It is ignored.`,
      );
    }
    perspectives.push({
      id,
      label: typeof def.label === "string" && def.label !== "" ? def.label : id,
      description: typeof def.description === "string" ? def.description : "",
      tags,
      conditions,
      rules,
      hiddenKinds: onlyKinds ? null : (hiddenKinds ?? []),
      onlyKinds,
      focus,
      sequence: def.sequence === true,
      arrows,
      paths,
      reach,
      matrix,
    });
  });
  return { perspectives, problems };
}

/**
 * The link kinds that a perspective switches off, for a map with the given kinds.
 * "" stands for links without a kind. With `onlyKinds`, everything else is switched off.
 */
export function hiddenKindsOf(perspective: Perspective, kindNames: readonly string[]): string[] {
  if (perspective.onlyKinds === null) return perspective.hiddenKinds ?? [];
  const shown = new Set(perspective.onlyKinds);
  return [...kindNames, ""].filter((kind) => !shown.has(kind));
}
