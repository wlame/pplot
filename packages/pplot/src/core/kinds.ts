/**
 * Kinds: named presentation records. A kind says which mark a card shows, in which tone, and
 * whether the card is a white card or a tinted area. Kinds are data, not code: adding one is
 * adding a row to a table.
 */
import type { KindDef, MapNode, Problem, ResolvedKind } from "./types";

/** Shorthand used only to keep the table below readable. */
function kind(
  name: string,
  mark: ResolvedKind["mark"],
  tone: ResolvedKind["tone"],
  surface: ResolvedKind["surface"] = "card",
  shape: ResolvedKind["shape"] = "card",
): ResolvedKind {
  return { name, mark, tone, surface, shape };
}

/**
 * The kinds every map can use without declaring them.
 * Each row differs from every other row in mark, tone or surface, so that kinds can be told
 * apart without relying on colour alone.
 */
export const BUILT_IN_KINDS: Readonly<Record<string, ResolvedKind>> = Object.freeze({
  // Generic structure.
  group: kind("group", "square", "gray"),
  area: kind("area", "square", "gray", "tint"),
  external: kind("external", "diamond", "gray", "card", "dashed"),
  note: kind("note", "bar", "gray"),
  // System architecture.
  service: kind("service", "square", "teal"),
  database: kind("database", "circle", "purple", "card", "cylinder"),
  table: kind("table", "bar", "purple", "card", "table"),
  queue: kind("queue", "circle", "amber"),
  topic: kind("topic", "bar", "amber", "card", "pill"),
  // Code.
  module: kind("module", "square", "blue"),
  class: kind("class", "diamond", "blue"),
  function: kind("function", "triangle", "blue"),
  folder: kind("folder", "square", "coral"),
  file: kind("file", "bar", "coral", "card", "document"),
  // Network.
  network: kind("network", "circle", "gray", "tint"),
  host: kind("host", "diamond", "coral"),
  port: kind("port", "circle", "coral"),
  // State machines: states, and the pseudo-states where a machine starts, ends or chooses.
  state: kind("state", "circle", "blue", "card", "pill"),
  initial: kind("initial", "circle", "gray", "card", "dot"),
  final: kind("final", "ring", "gray", "card", "ring"),
  choice: kind("choice", "diamond", "amber", "card", "diamond"),
  // The C4 model: the people who use a system, and the software system as an area. Its
  // containers and components are services, databases, modules and classes.
  person: kind("person", "person", "blue", "card", "pill"),
  system: kind("system", "square", "blue", "tint"),
});

/** The kind used for a container with a missing or unknown kind. */
const CONTAINER_FALLBACK = "group";
/** The kind used for a leaf with a missing or unknown kind. */
const LEAF_FALLBACK = "note";

/** The values a kind may use for each field. The JSON Schemas of the format list them too. */
export const MARKS: ReadonlySet<string> = new Set([
  "square",
  "circle",
  "diamond",
  "triangle",
  "bar",
  "ring",
  "person",
]);
export const TONES: ReadonlySet<string> = new Set([
  "teal",
  "amber",
  "purple",
  "blue",
  "coral",
  "gray",
]);
export const SURFACES: ReadonlySet<string> = new Set(["card", "tint"]);
export const SHAPES: ReadonlySet<string> = new Set([
  "card",
  "cylinder",
  "table",
  "document",
  "pill",
  "dashed",
  "dot",
  "ring",
  "diamond",
]);

/**
 * Shapes that are drawn as a symbol in place of a card: the pseudo-states of a state
 * machine. "dot" is a filled circle (where the machine starts), "ring" a circle with a dot
 * (where it ends), "diamond" a choice. A symbol has no card around it, so arrows end at the
 * symbol (`symbolBox`). It applies to leaves; a container keeps its card.
 */
export const SYMBOL_SHAPES: ReadonlySet<string> = new Set(["dot", "ring", "diamond"]);

/**
 * Combines the built-in kinds with the kinds declared in a map.
 *
 * A declared kind inherits every field it does not set from the kind named in `extends`
 * ("group" when absent). Problems are reported as warnings and never stop the map: a cycle
 * of `extends`, an unknown `extends` target, an unknown field value, or an attempt to
 * redefine a built-in kind. In each case the affected field falls back to the inherited value.
 *
 * The chains of `extends` are followed with a loop and an explicit list, not with recursion,
 * so that a hostile map with a chain of many thousands of kinds cannot overflow the stack.
 */
export function resolveKinds(custom: Record<string, KindDef> = {}): {
  kinds: Map<string, ResolvedKind>;
  problems: Problem[];
} {
  const kinds = new Map<string, ResolvedKind>(Object.entries(BUILT_IN_KINDS));
  const problems: Problem[] = [];
  const warn = (code: Problem["code"], message: string) =>
    problems.push({ severity: "warning", code, message });
  const group = BUILT_IN_KINDS[CONTAINER_FALLBACK]!;

  // `Object.entries` lists only the object's own keys, so a key such as "__proto__" in
  // hostile JSON cannot reach the prototype chain.
  const declared = new Map<string, KindDef>();
  for (const [name, def] of Object.entries(custom)) {
    if (kinds.has(name)) {
      warn("bad-kind", `The built-in kind "${name}" cannot be redefined.`);
    } else if (typeof def !== "object" || def === null || Array.isArray(def)) {
      warn("bad-kind", `Kind "${name}" must be an object.`);
    } else {
      declared.set(name, def);
    }
  }

  /** Returns the field value when it is one of the allowed values, otherwise the inherited one. */
  const pick = <T extends string>(
    name: string,
    field: string,
    value: unknown,
    allowed: ReadonlySet<string>,
    inherited: T,
  ): T => {
    if (value === undefined) return inherited;
    if (typeof value === "string" && allowed.has(value)) return value as T;
    warn("bad-kind", `Kind "${name}" has an unknown ${field}. The inherited value is used.`);
    return inherited;
  };

  for (const start of declared.keys()) {
    if (kinds.has(start)) continue;
    // Follow the chain of "extends" from `start` until something already resolved is met.
    const path: string[] = [];
    const onPath = new Set<string>();
    const cyclic = new Set<string>();
    let name = start;
    for (;;) {
      if (kinds.has(name)) break;
      if (onPath.has(name)) {
        // The chain came back to a kind it already passed: everything from there on is a cycle.
        for (const member of path.slice(path.indexOf(name))) cyclic.add(member);
        break;
      }
      const def = declared.get(name);
      if (!def) {
        warn("unknown-kind", `Kind "${path[path.length - 1]}" extends the unknown kind "${name}".`);
        break;
      }
      onPath.add(name);
      path.push(name);
      name = typeof def.extends === "string" ? def.extends : CONTAINER_FALLBACK;
    }
    // Resolve the chain backwards: the last kind on the path first, then those that extend it.
    let base = kinds.get(name) ?? group;
    for (let i = path.length - 1; i >= 0; i--) {
      const member = path[i]!;
      const def = declared.get(member)!;
      if (cyclic.has(member)) {
        warn("kind-cycle", `Kind "${member}" is part of a cycle of "extends".`);
        base = group;
      }
      const resolved: ResolvedKind = {
        name: member,
        mark: pick(member, "mark", def.mark, MARKS, base.mark),
        tone: pick(member, "tone", def.tone, TONES, base.tone),
        surface: pick(member, "surface", def.surface, SURFACES, base.surface),
        shape: pick(member, "shape", def.shape, SHAPES, base.shape),
      };
      kinds.set(member, resolved);
      base = resolved;
    }
  }
  return { kinds, problems };
}

/**
 * The kind to draw a node with. A missing or unknown kind falls back by role: "group" for a
 * container and "note" for a leaf.
 */
export function kindOf(
  kinds: Map<string, ResolvedKind>,
  node: MapNode,
  isContainer: boolean,
): ResolvedKind {
  const named = node.kind === undefined ? undefined : kinds.get(node.kind);
  if (named) return named;
  return kinds.get(isContainer ? CONTAINER_FALLBACK : LEAF_FALLBACK)!;
}
