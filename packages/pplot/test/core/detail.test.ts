import { expect, test } from "bun:test";
import fc from "fast-check";
import { applyZoom, fitNode, nodePlacement } from "../../src/core/camera";
import {
  DEFAULT_DETAIL,
  childVisibility,
  ENTERED_OPENNESS,
  hitTest,
  locationOf,
  openness,
  walkDetail,
} from "../../src/core/detail";
import { computeLayout } from "../../src/core/layout/compute";
import { isAncestorOrSelf } from "../../src/core/links";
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
  expect(openness(230, 143, VP)).toBe(0);
  expect(openness(1000, 600, VP)).toBe(1);
  expect(openness(400, 250, VP)).toBe(1);
  const half = openness(320, 200, VP);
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
  // 24% of a 400 px view is 96 px, but opening never starts below 220 px (capped at 60% of the view).
  expect(openness(200, 125, { width: 400, height: 4000 })).toBe(0);
  // 24% of a 4000 px view is 960 px, but opening starts at 640 px at the latest.
  expect(openness(800, 500, { width: 4000, height: 4000 })).toBeGreaterThan(0);
});

test("an empty view gives openness 0", () => {
  expect(openness(500, 300, { width: 0, height: 0 })).toBe(0);
});

test("children of a closed container are not visited, and alpha follows the parents' openness", () => {
  const { index, layout, camera } = setup(shopMap());
  const seen = new Map<string, { alpha: number; open: number }>();
  walkDetail(index, layout, camera, VP, DEFAULT_DETAIL, (ix, _l, _t, _w, _h, alpha, open) => {
    seen.set(index.nodes[ix]!.id, { alpha, open });
  });
  // "a" is open at the overview; "a/b" is small and closed, so "a/b/d" is not visited.
  expect([...seen.keys()]).toEqual(["a", "a/b", "a/c", "e"]);
  expect(seen.get("a")!.alpha).toBe(1);
  expect(seen.get("a/b")!.alpha).toBeCloseTo(childVisibility(seen.get("a")!.open), 12);
  expect(seen.get("a/b")!.open).toBeLessThan(0.05); // closed, or only just starting to open
  expect(seen.get("e")!.open).toBe(0); // a node without children never opens
});

test("children appear only in the later part of the opening", () => {
  expect(childVisibility(0)).toBe(0);
  expect(childVisibility(0.3)).toBe(0);
  expect(childVisibility(0.65)).toBeCloseTo(0.5, 9);
  expect(childVisibility(1)).toBe(1);
});

test("hit testing returns a closed container, not what is hidden inside it", () => {
  const { index, layout, camera } = setup(shopMap());
  const bIx = index.ixById.get("a/b")!;
  const d = nodePlacement(camera, index, layout, index.ixById.get("a/b/d")!);
  // "a/b" is closed at the overview, so a point over "a/b/d" means "a/b".
  expect(
    hitTest(index, layout, camera, VP, DEFAULT_DETAIL, d.left + d.width / 2, d.top + d.height / 2),
  ).toBe(bIx);
  expect(hitTest(index, layout, camera, VP, DEFAULT_DETAIL, 2, 2)).toBeNull();
});

test("hit testing enters a container once it is mostly open", () => {
  const { index, layout, camera } = setup(shopMap());
  const dIx = index.ixById.get("a/b/d")!;
  const p = nodePlacement(camera, index, layout, dIx);
  const near = applyZoom(camera, index, layout, VP, p.left + p.width / 2, p.top + p.height / 2, 3);
  const q = nodePlacement(near, index, layout, dIx);
  const b = nodePlacement(near, index, layout, index.ixById.get("a/b")!);
  expect(openness(b.width, b.height, VP)).toBeGreaterThanOrEqual(ENTERED_OPENNESS);
  expect(hitTest(index, layout, near, VP, DEFAULT_DETAIL, q.left + 5, q.top + 5)).toBe(dIx);
});

test("the location is the deepest mostly-open container at the centre", () => {
  const { index, layout, camera } = setup(deepMap());
  // At the overview the large top-level container is already open, so the reader is "in" it.
  expect(locationOf(index, layout, camera, VP, DEFAULT_DETAIL)).toBe(index.ixById.get("c0")!);
  const c3 = index.ixById.get("c0/c1/c2/c3")!;
  const inside = fitNode(index, layout, c3, VP);
  // The view shows "c3". The location is "c3" itself, or a container inside it that is
  // already open at this size.
  const location = locationOf(index, layout, inside, VP, DEFAULT_DETAIL);
  expect(isAncestorOrSelf(index, c3, location)).toBe(true);
  const empty = setup({ version: 1, nodes: [] });
  expect(locationOf(empty.index, empty.layout, empty.camera, VP, DEFAULT_DETAIL)).toBe(ROOT);
});
