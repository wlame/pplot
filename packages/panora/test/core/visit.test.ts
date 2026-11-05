import { expect, test } from "bun:test";
import { applyZoom, type Camera, fitNode, nodePlacement } from "../../src/core/camera";
import { computeLayout, type LayoutTable } from "../../src/core/layout/compute";
import { buildIndex, type MapIndex, ROOT } from "../../src/core/tree";
import type { CompiledMap } from "../../src/core/types";
import { MIN_DRAW_PX, walkVisible } from "../../src/core/visit";
import { deepMap, shopMap } from "../fixtures";

const VP = { width: 1000, height: 600 };

function visited(
  map: CompiledMap,
  change?: (c: Camera, i: MapIndex, l: LayoutTable) => Camera,
): string[] {
  const index = buildIndex(map);
  const { layout } = computeLayout(index);
  let cam = fitNode(index, layout, ROOT, VP);
  if (change) cam = change(cam, index, layout);
  const ids: string[] = [];
  walkVisible(index, layout, cam, VP, (ix) => {
    ids.push(index.nodes[ix]!.id);
    return undefined;
  });
  return ids;
}

test("at the overview every large-enough node is visited, parents first", () => {
  expect(visited(shopMap())).toEqual(["a", "a/b", "a/b/d", "a/c", "e"]);
});

test("a node outside the viewport is not visited", () => {
  const ids = visited(shopMap(), (cam, index, layout) => {
    const p = nodePlacement(cam, index, layout, index.ixById.get("a/b/d")!);
    return applyZoom(cam, index, layout, VP, p.left + p.width / 2, p.top + p.height / 2, 40);
  });
  expect(ids).toContain("a/b/d");
  expect(ids).not.toContain("e");
  expect(ids).not.toContain("a/c");
});

test("returning false skips the subtree", () => {
  const index = buildIndex(shopMap());
  const { layout } = computeLayout(index);
  const ids: string[] = [];
  walkVisible(index, layout, fitNode(index, layout, ROOT, VP), VP, (ix) => {
    ids.push(index.nodes[ix]!.id);
    return index.nodes[ix]!.id !== "a/b";
  });
  expect(ids).toEqual(["a", "a/b", "a/c", "e"]);
});

test("nodes narrower than the minimum are skipped with their subtree", () => {
  const map = deepMap();
  const ids = visited(map);
  expect(ids).toContain("c0");
  expect(ids).not.toContain(map.nodes.at(-1)!.id); // far below the minimum at the overview
});

test("every visited rectangle is at least the minimum width and touches the view", () => {
  const index = buildIndex(deepMap());
  const { layout } = computeLayout(index);
  walkVisible(index, layout, fitNode(index, layout, ROOT, VP), VP, (_ix, left, top, w, h) => {
    expect(w).toBeGreaterThanOrEqual(MIN_DRAW_PX);
    expect(left < VP.width && top < VP.height && left + w > 0 && top + h > 0).toBe(true);
    return undefined;
  });
});
