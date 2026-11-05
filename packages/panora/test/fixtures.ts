import type { CompiledMap, MapNode } from "../src/core/types";

/** Builds a node from its full id. The parent id is derived from the id path. */
export function n(id: string, extra: Partial<MapNode> = {}): MapNode {
  const cut = id.lastIndexOf("/");
  const node: MapNode = { id, ...extra };
  if (cut >= 0) node.parentId = id.slice(0, cut);
  return node;
}

/**
 * A small map with three levels:
 *
 *   a ── b ── d
 *    └── c
 *   e
 */
export function shopMap(): CompiledMap {
  return {
    version: 1,
    nodes: [n("a"), n("a/b"), n("a/b/d"), n("a/c"), n("e")],
    links: [
      { from: "a/b/d", to: "a/c" },
      { from: "a/c", to: "e" },
    ],
  };
}

/**
 * A chain of containers: c0, c0/c1, c0/c1/c2, and so on. Each chain node is followed by one
 * sibling leaf named "s" on the same level. The last node in the list is the deepest leaf.
 */
export function deepMap(levels = 12): CompiledMap {
  const nodes: MapNode[] = [];
  let prefix = "";
  for (let level = 0; level < levels; level++) {
    nodes.push(n(`${prefix}c${level}`));
    nodes.push(n(`${prefix}s`));
    prefix = `${prefix}c${level}/`;
  }
  return { version: 1, nodes };
}
