import { expect, test } from "bun:test";
import { buildIndex, childrenOf, labelOf, ROOT } from "../../src/core/tree";
import { deepMap, n, shopMap } from "../fixtures";

test("index follows input order and declared child order", () => {
  const index = buildIndex(shopMap());
  expect(index.topLevel).toEqual([0, 4]);
  expect(index.children[0]).toEqual([1, 3]);
  expect(Array.from(index.parent)).toEqual([ROOT, 0, 1, 0, ROOT]);
  expect(Array.from(index.depth)).toEqual([0, 1, 2, 1, 0]);
  expect(childrenOf(index, ROOT)).toEqual([0, 4]);
  expect(childrenOf(index, 1)).toEqual([2]);
});

test("a parent may come after its child in the list", () => {
  const index = buildIndex({ version: 1, nodes: [n("p/c"), n("p")] });
  expect(index.topLevel).toEqual([1]);
  expect(index.children[1]).toEqual([0]);
  expect(Array.from(index.depth)).toEqual([1, 0]);
});

test("the label defaults to the last id segment", () => {
  expect(labelOf(n("a/b/d"))).toBe("d");
  expect(labelOf(n("a", { label: "Alpha" }))).toBe("Alpha");
  expect(labelOf(n("a", { label: "" }))).toBe("a");
});

test("a very deep tree is indexed without overflowing the stack", () => {
  const index = buildIndex(deepMap(5000));
  expect(index.depth[index.nodes.length - 1]).toBe(4999);
});
