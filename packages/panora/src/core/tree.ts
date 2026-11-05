/**
 * The tree index: fast lookups over the flat node list of a validated map.
 *
 * Nodes are addressed by their position in the list (a small integer) instead of by id,
 * because number lookups in typed arrays are much faster than string lookups, and the
 * drawing code runs them thousands of times per frame.
 */
import type { CompiledMap, MapNode, NodeId } from "./types";

/** Index of the invisible root, the parent of all top-level nodes. */
export const ROOT = -1;

/** Lookups over a map. Build it once per data load with {@link buildIndex}. */
export interface MapIndex {
  /** The nodes in input order. A node's index is its position here. */
  readonly nodes: readonly MapNode[];
  readonly ixById: ReadonlyMap<NodeId, number>;
  /** Parent index per node; {@link ROOT} for top-level nodes. Int32Array is a fixed-size array of 32-bit integers. */
  readonly parent: Int32Array;
  /** Child indexes per node, in declared order. */
  readonly children: readonly (readonly number[])[];
  readonly topLevel: readonly number[];
  /** Depth per node; 0 for top-level nodes. */
  readonly depth: Int32Array;
}

/**
 * Builds the index. Call it only with a map that passed validation: the function relies on
 * unique ids, existing parents and the absence of cycles.
 */
export function buildIndex(map: CompiledMap): MapIndex {
  const nodes = map.nodes;
  const ixById = new Map<NodeId, number>();
  nodes.forEach((node, ix) => {
    ixById.set(node.id, ix);
  });

  const parent = new Int32Array(nodes.length).fill(ROOT);
  const children: number[][] = nodes.map(() => []);
  const topLevel: number[] = [];
  nodes.forEach((node, ix) => {
    const parentIx = node.parentId === undefined ? ROOT : (ixById.get(node.parentId) ?? ROOT);
    parent[ix] = parentIx;
    if (parentIx === ROOT) topLevel.push(ix);
    else children[parentIx]!.push(ix);
  });

  // Depth is filled from the top down with an explicit stack, so that a very deep tree cannot
  // overflow the call stack.
  const depth = new Int32Array(nodes.length);
  const stack = [...topLevel];
  while (stack.length > 0) {
    const ix = stack.pop()!;
    for (const child of children[ix]!) {
      depth[child] = depth[ix]! + 1;
      stack.push(child);
    }
  }
  return { nodes, ixById, parent, children, topLevel, depth };
}

/** Children of a node, in declared order. Accepts {@link ROOT}. */
export function childrenOf(index: MapIndex, ix: number): readonly number[] {
  return ix === ROOT ? index.topLevel : index.children[ix]!;
}

/** The text to show for a node: its label, or the last segment of its id. */
export function labelOf(node: MapNode): string {
  if (typeof node.label === "string" && node.label !== "") return node.label;
  return node.id.slice(node.id.lastIndexOf("/") + 1);
}

/**
 * The deepest node that contains both `a` and `b` (a node contains itself).
 * Returns {@link ROOT} when the two share no real ancestor. Accepts ROOT as an argument.
 */
export function lowestCommonAncestor(index: MapIndex, a: number, b: number): number {
  let x = a;
  let y = b;
  const depthOf = (ix: number) => (ix === ROOT ? -1 : index.depth[ix]!);
  // Bring the deeper one up to the level of the other, then climb together.
  while (depthOf(x) > depthOf(y)) x = index.parent[x]!;
  while (depthOf(y) > depthOf(x)) y = index.parent[y]!;
  while (x !== y) {
    x = index.parent[x]!;
    y = index.parent[y]!;
  }
  return x;
}
