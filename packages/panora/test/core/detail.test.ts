import { expect, test } from "bun:test";
import fc from "fast-check";
import { applyZoom, fitNode, nodePlacement } from "../../src/core/camera";
import {
  DEFAULT_DETAIL,
  ENTERED_OPENNESS,
  hitTest,
  locationOf,
  openness,
  walkDetail,
} from "../../src/core/detail";
import { computeLayout } from "../../src/core/layout/compute";
import { buildIndex, ROOT } from "../../src/core/tree";
import type { CompiledMap } from "../../src/core/types";
import { deepMap, shopMap } from "../fixtures";

const VP = { width: 1000, height: 600 };

function setup(map: CompiledMap) {
  const index = buildIndex(map);
  const { layout } = computeLayout(index);
  return { index, layout, camera: fitNode(index, layout, ROOT, VP) };
}

test("a small card is closed and a view-covering card is open", () => {
  expect(openness(100, 62, VP)).toBe(0);
  expect(openness(349, 200, VP)).toBe(0);
  expect(openness(1000, 600, VP)).toBe(1);
  expect(openness(560, 350, VP)).toBe(1);
  const half = openness(450, 281, VP);
  expect(half).toBeGreaterThan(0);
  expect(half).toBeLessThan(1);
});

test("height counts as much as width", () => {
  expect(openness(100, 600, VP)).toBe(1);
});

test("openness never decreases when a card grows", () => {
  fc.assert(
    fc.property(
      fc.double({ min: 1, max: 3000, noNaN: true }),
      fc.double({ min: 1, max: 1.5, noNaN: true }),
      fc.integer({ min: 200, max: 3000 }),
      fc.integer({ min: 200, max: 2000 }),
      (width, growth, vw, vh) => {
        const viewport = { width: vw, height: vh };
        const small = openness(width, width / 1.6, viewport);
        const large = openness(width * growth, (width * growth) / 1.6, viewport);
        expect(large).toBeGreaterThanOrEqual(small);
        expect(small).toBeGreaterThanOrEqual(0);
        expect(large).toBeLessThanOrEqual(1);
      },
    ),
  );
});

test("a card that covers the view is fully open in any view size", () => {
  for (const [vw, vh] of [
    [200, 150],
    [320, 600],
    [1000, 600],
    [3840, 2160],
  ] as const) {
    expect(openness(vw, vh, { width: vw, height: vh })).toBe(1);
  }
});

test("the pixel limits delay opening in a small view and advance it in a large one", () => {
  // 35% of a 400 px view is 140 px, but opening never starts below 240 px (capped at 60% of the view).
  expect(openness(200, 125, { width: 400, height: 4000 })).toBe(0);
  // 35% of a 3000 px view is 1050 px, but opening starts at 640 px at the latest.
  expect(openness(800, 500, { width: 3000, height: 3000 })).toBeGreaterThan(0);
});

test("an empty view gives openness 0", () => {
  expect(openness(500, 300, { width: 0, height: 0 })).toBe(0);
});

test("children of a closed container are not visited, and alpha is the parents' openness", () => {
  const { index, layout, camera } = setup(shopMap());
  const seen = new Map<string, { alpha: number; open: number }>();
  walkDetail(index, layout, camera, VP, DEFAULT_DETAIL, (ix, _l, _t, _w, _h, alpha, open) => {
    seen.set(index.nodes[ix]!.id, { alpha, open });
  });
  expect([...seen.keys()]).toEqual(["a", "a/b", "a/c", "e"]);
  expect(seen.get("a")!.alpha).toBe(1);
  expect(seen.get("a/b")!.alpha).toBeCloseTo(seen.get("a")!.open, 12);
  expect(seen.get("e")!.open).toBe(0); // a node without children never opens
});

test("hit testing returns a closed container, not what is hidden inside it", () => {
  const { index, layout, camera } = setup(shopMap());
  const a = index.ixById.get("a")!;
  const b = nodePlacement(camera, index, layout, index.ixById.get("a/b")!);
  // "a" is only slightly open at the overview, so a point over "a/b" still means "a".
  expect(
    hitTest(index, layout, camera, VP, DEFAULT_DETAIL, b.left + b.width / 2, b.top + b.height / 2),
  ).toBe(a);
  expect(hitTest(index, layout, camera, VP, DEFAULT_DETAIL, 2, 2)).toBeNull();
});

test("hit testing enters a container once it is mostly open", () => {
  const { index, layout, camera } = setup(shopMap());
  const bIx = index.ixById.get("a/b")!;
  const p = nodePlacement(camera, index, layout, bIx);
  const near = applyZoom(camera, index, layout, VP, p.left + p.width / 2, p.top + p.height / 2, 2);
  const q = nodePlacement(near, index, layout, bIx);
  expect(openness(nodePlacement(near, index, layout, 0).width, 1, VP)).toBeGreaterThanOrEqual(
    ENTERED_OPENNESS,
  );
  expect(hitTest(index, layout, near, VP, DEFAULT_DETAIL, q.left + 5, q.top + 5)).toBe(bIx);
});

test("the location is the deepest mostly-open container at the centre", () => {
  const { index, layout, camera } = setup(deepMap());
  // At the overview no container is mostly open yet, so the reader is "at the top".
  expect(locationOf(index, layout, camera, VP, DEFAULT_DETAIL)).toBe(ROOT);
  const c3 = index.ixById.get("c0/c1/c2/c3")!;
  const inside = fitNode(index, layout, c3, VP);
  expect(locationOf(index, layout, inside, VP, DEFAULT_DETAIL)).toBe(c3);
  const empty = setup({ version: 1, nodes: [] });
  expect(locationOf(empty.index, empty.layout, empty.camera, VP, DEFAULT_DETAIL)).toBe(ROOT);
});
