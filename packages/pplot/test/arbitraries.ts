import fc from "fast-check";
import type { CompiledMap, MapNode } from "../src/core/types";

const MAX_DEPTH = 6;

/**
 * A random valid map for property tests: a tree with at least one node, at most `maxNodes`
 * nodes and at most six levels. Weights are sometimes missing and sometimes unusable.
 */
export function arbMap(maxNodes = 60): fc.Arbitrary<CompiledMap> {
  const weight = fc.oneof(
    fc.constant(undefined),
    fc.double({ min: 0.1, max: 20, noNaN: true }),
    fc.constantFrom(0, -1, Number.NaN),
  );
  // Each entry describes one node: which earlier node is its parent (as a share of the nodes
  // created so far; values below zero mean "top level"), and its weight.
  const entry = fc.record({
    parentPick: fc.double({ min: -0.3, max: 0.999, noNaN: true }),
    weight,
  });
  return fc.array(entry, { minLength: 1, maxLength: maxNodes }).map((entries) => {
    const nodes: MapNode[] = [];
    const depths: number[] = [];
    entries.forEach((e, i) => {
      let parent = e.parentPick < 0 || i === 0 ? -1 : Math.floor(e.parentPick * i);
      if (parent >= 0 && depths[parent]! >= MAX_DEPTH - 1) parent = -1;
      const node: MapNode =
        parent < 0
          ? { id: `n${i}` }
          : { id: `${nodes[parent]!.id}/n${i}`, parentId: nodes[parent]!.id };
      if (e.weight !== undefined) node.weight = e.weight;
      nodes.push(node);
      depths.push(parent < 0 ? 0 : depths[parent]! + 1);
    });
    return { version: 1, nodes } satisfies CompiledMap;
  });
}
