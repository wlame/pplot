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
): ResolvedKind {
  return { name, mark, tone, surface };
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
  external: kind("external", "diamond", "gray"),
  note: kind("note", "bar", "gray"),
  // System architecture.
  service: kind("service", "square", "teal"),
  database: kind("database", "circle", "purple"),
  table: kind("table", "bar", "purple"),
  queue: kind("queue", "circle", "amber"),
  topic: kind("topic", "bar", "amber"),
  // Code.
  module: kind("module", "square", "blue"),
  class: kind("class", "diamond", "blue"),
  function: kind("function", "triangle", "blue"),
  folder: kind("folder", "square", "coral"),
  file: kind("file", "bar", "coral"),
  // Network.
  network: kind("network", "circle", "gray", "tint"),
  host: kind("host", "diamond", "coral"),
  port: kind("port", "circle", "coral"),
});

/** The kind used for a container with a missing or unknown kind. */
const CONTAINER_FALLBACK = "group";
/** The kind used for a leaf with a missing or unknown kind. */
const LEAF_FALLBACK = "note";

/**
 * Combines the built-in kinds with the kinds declared in a map.
 *
 * A declared kind inherits every field it does not set from the kind named in `extends`
 * ("group" when absent). A cycle of `extends`, or an unknown `extends` target, is reported
 * and the kind inherits from "group".
 */
export function resolveKinds(custom: Record<string, KindDef> = {}): {
  kinds: Map<string, ResolvedKind>;
  problems: Problem[];
} {
  const kinds = new Map<string, ResolvedKind>(Object.entries(BUILT_IN_KINDS));
  const problems: Problem[] = [];
  const group = BUILT_IN_KINDS[CONTAINER_FALLBACK]!;
  // `Object.entries` lists only the object's own keys, so a key such as "__proto__" in
  // hostile JSON cannot reach the prototype chain.
  const declared = new Map<string, KindDef>(Object.entries(custom));

  // Names currently being resolved. Meeting one of them again means a cycle.
  const inProgress = new Set<string>();

  function resolve(name: string): ResolvedKind {
    const done = kinds.get(name);
    if (done && !inProgress.has(name)) return done;
    const def = declared.get(name);
    if (!def) return group;

    let base = group;
    const parentName = def.extends;
    if (parentName !== undefined) {
      if (inProgress.has(parentName) || parentName === name) {
        problems.push({
          severity: "warning",
          code: "kind-cycle",
          message: `Kind "${name}" extends itself through "${parentName}".`,
        });
      } else if (!kinds.has(parentName) && !declared.has(parentName)) {
        problems.push({
          severity: "warning",
          code: "unknown-kind",
          message: `Kind "${name}" extends the unknown kind "${parentName}".`,
        });
      } else {
        inProgress.add(name);
        base = resolve(parentName);
        inProgress.delete(name);
      }
    }
    const resolved: ResolvedKind = {
      name,
      mark: def.mark ?? base.mark,
      tone: def.tone ?? base.tone,
      surface: def.surface ?? base.surface,
    };
    kinds.set(name, resolved);
    return resolved;
  }

  for (const name of declared.keys()) {
    if (!kinds.has(name) || !(name in BUILT_IN_KINDS)) resolve(name);
  }
  // A kind that was part of a cycle may have been resolved before the cycle was noticed on
  // its partner. Report the partner too, and reset both to plain inheritance from "group".
  const cyclic = findCyclicKinds(declared);
  for (const name of cyclic) {
    const def = declared.get(name)!;
    kinds.set(name, {
      name,
      mark: def.mark ?? group.mark,
      tone: def.tone ?? group.tone,
      surface: def.surface ?? group.surface,
    });
  }
  const reported = problems.filter((p) => p.code === "kind-cycle").length;
  for (let i = reported; i < cyclic.length; i++) {
    problems.push({
      severity: "warning",
      code: "kind-cycle",
      message: `Kind "${cyclic[i]}" is part of a cycle of "extends".`,
    });
  }
  return { kinds, problems };
}

/** Returns the declared kinds whose `extends` chain leads back to themselves. */
function findCyclicKinds(declared: Map<string, KindDef>): string[] {
  const cyclic: string[] = [];
  for (const start of declared.keys()) {
    const visited = new Set<string>([start]);
    let current = declared.get(start)?.extends;
    while (current !== undefined && declared.has(current)) {
      if (current === start) {
        cyclic.push(start);
        break;
      }
      if (visited.has(current)) break; // A cycle further along that does not include `start`.
      visited.add(current);
      current = declared.get(current)?.extends;
    }
  }
  return cyclic;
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
