import { expect, test } from "bun:test";
import { computeLayout } from "../../src/core/layout/compute";
import { minimapNodes, moveToShow, pathTo, viewOnMap } from "../../src/core/minimap";
import { buildIndex } from "../../src/core/tree";
import { deepMap, shopMap } from "../fixtures";

test("the minimap holds the nodes down to a depth, with their places on the whole map", () => {
  const map = shopMap(); // a (with b, c inside; d inside b) and e
  const index = buildIndex(map);
  const { layout } = computeLayout(index);
  const id = (ix: number) => map.nodes[ix]!.id;
  const top = minimapNodes(index, layout, 0);
  expect(top.map((node) => id(node.ix))).toEqual(["a", "e"]);
  const two = minimapNodes(index, layout, 1);
  expect(two.map((node) => id(node.ix))).toEqual(["a", "e", "a/b", "a/c"]);
  expect(two.map((node) => node.depth)).toEqual([0, 0, 1, 1]);
  // Every place is inside the whole map, and an inner node is inside its container.
  const a = two[0]!;
  const b = two[2]!;
  for (const node of two) {
    expect(node.x).toBeGreaterThanOrEqual(0);
    expect(node.y).toBeGreaterThanOrEqual(0);
    expect(node.x + node.w).toBeLessThanOrEqual(1 + 1e-9);
    expect(node.y + node.h).toBeLessThanOrEqual(1 + 1e-9);
  }
  expect(b.x).toBeGreaterThan(a.x);
  expect(b.x + b.w).toBeLessThan(a.x + a.w);
  expect(b.y).toBeGreaterThan(a.y);
  // A top-level node's place is its own layout rectangle.
  expect(a.w).toBeCloseTo(layout.rects[2]!, 12);
});

test("the view is given as a share of the map", () => {
  // The map is 2000 by 1000 pixels on screen; the view is 500 by 250 and starts 400, 100 inside it.
  const view = viewOnMap(
    { left: -400, top: -100, width: 2000, height: 1000 },
    { width: 500, height: 250 },
  );
  expect(view).toEqual({ x: 0.2, y: 0.1, w: 0.25, h: 0.25 });
  // A view that shows ground around the map reaches outside 0 to 1.
  const around = viewOnMap(
    { left: 100, top: 50, width: 400, height: 200 },
    { width: 800, height: 400 },
  );
  expect(around.x).toBeLessThan(0);
  expect(around.w).toBeGreaterThan(1);
});

test("the move that brings a point of the map to the middle of the view", () => {
  const root = { left: -400, top: -100, width: 2000, height: 1000 };
  const viewport = { width: 500, height: 250 };
  // The middle of the map is at 600, 400 on screen; the middle of the view is at 250, 125.
  expect(moveToShow({ x: 0.5, y: 0.5 }, root, viewport)).toEqual({ dx: -350, dy: -275 });
  // After that move, the point is in the middle of the view.
  const moved = { ...root, left: root.left - 350, top: root.top - 275 };
  const view = viewOnMap(moved, viewport);
  expect(view.x + view.w / 2).toBeCloseTo(0.5, 12);
  expect(view.y + view.h / 2).toBeCloseTo(0.5, 12);
});

test("the path to a node starts at the top and ends at the node", () => {
  const map = deepMap(4);
  const index = buildIndex(map);
  const deepest = index.ixById.get("c0/c1/c2/c3")!;
  expect(pathTo(index, deepest).map((ix) => map.nodes[ix]!.id)).toEqual([
    "c0",
    "c0/c1",
    "c0/c1/c2",
    "c0/c1/c2/c3",
  ]);
  expect(pathTo(index, index.ixById.get("c0")!)).toHaveLength(1);
  expect(pathTo(index, -1)).toEqual([]);
});
