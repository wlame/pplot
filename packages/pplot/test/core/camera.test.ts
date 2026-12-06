import { expect, test } from "bun:test";
import fc from "fast-check";
import {
  applyPan,
  applyZoom,
  type Camera,
  fitNode,
  initialCamera,
  KEEP_IN_VIEW_FRACTION,
  MAX_ANCHOR_WIDTH_PX,
  MAX_LEAF_VIEW_FACTOR,
  MAX_STRADDLE_VIEW_FACTOR,
  MIN_ROOT_VIEW_FRACTION,
  nodePlacement,
  normalizeAnchor,
} from "../../src/core/camera";
import { computeLayout, type LayoutTable } from "../../src/core/layout/compute";
import { buildIndex, type MapIndex, ROOT } from "../../src/core/tree";
import type { CompiledMap } from "../../src/core/types";
import { arbMap } from "../arbitraries";
import { deepMap, shopMap } from "../fixtures";

const VP = { width: 1000, height: 600 };

function setup(map: CompiledMap) {
  const index = buildIndex(map);
  const { layout } = computeLayout(index);
  return { index, layout };
}

/** The same camera, expressed relative to the root and not normalised. */
function relativeToRoot(cam: Camera, index: MapIndex, layout: LayoutTable): Camera {
  const r = nodePlacement(cam, index, layout, ROOT);
  return { anchor: ROOT, left: r.left, top: r.top, width: r.width };
}

test("fitting the root centres the whole map inside the padding", () => {
  const { index, layout } = setup(shopMap());
  const root = nodePlacement(fitNode(index, layout, ROOT, VP), index, layout, ROOT);
  expect(root.left + root.width / 2).toBeCloseTo(500, 6);
  expect(root.top + root.height / 2).toBeCloseTo(300, 6);
  expect(root.left).toBeGreaterThanOrEqual(600 * 0.08 - 1e-6);
  expect(root.top).toBeGreaterThanOrEqual(600 * 0.08 - 1e-6);
});

test("fitting a node centres that node", () => {
  const { index, layout } = setup(shopMap());
  const d = index.ixById.get("a/b/d")!;
  const p = nodePlacement(fitNode(index, layout, d, VP), index, layout, d);
  expect(p.left + p.width / 2).toBeCloseTo(500, 6);
  expect(p.top + p.height / 2).toBeCloseTo(300, 6);
  expect(p.height).toBeCloseTo(600 - 2 * 48, 6);
});

test("an empty viewport gives the initial camera and never NaN", () => {
  const { index, layout } = setup(shopMap());
  const empty = { width: 0, height: 0 };
  const cam = fitNode(index, layout, ROOT, empty);
  expect(cam).toEqual(initialCamera());
  expect(applyZoom(cam, index, layout, empty, 0, 0, 2)).toEqual(cam);
  expect(applyPan(cam, index, layout, empty, 5, 5)).toEqual(cam);
});

test("unusable zoom factors and positions leave the camera unchanged", () => {
  const { index, layout } = setup(shopMap());
  const cam = fitNode(index, layout, ROOT, VP);
  for (const factor of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
    expect(applyZoom(cam, index, layout, VP, 500, 300, factor)).toBe(cam);
  }
  expect(applyZoom(cam, index, layout, VP, Number.NaN, 300, 2)).toBe(cam);
  expect(applyPan(cam, index, layout, VP, Number.NaN, 0)).toBe(cam);
});

test("zooming keeps the point under the pointer fixed", () => {
  fc.assert(
    fc.property(
      arbMap(),
      fc.double({ min: 100, max: 900, noNaN: true }),
      fc.double({ min: 100, max: 500, noNaN: true }),
      fc.double({ min: 0.8, max: 1.25, noNaN: true }),
      (map, px, py, factor) => {
        const { index, layout } = setup(map);
        const before = fitNode(index, layout, ROOT, VP);
        const after = applyZoom(before, index, layout, VP, px, py, factor);
        const r0 = nodePlacement(before, index, layout, ROOT);
        const r1 = nodePlacement(after, index, layout, ROOT);
        // The same relative position inside the root is under the pointer before and after.
        expect((px - r1.left) / r1.width).toBeCloseTo((px - r0.left) / r0.width, 6);
        expect((py - r1.top) / r1.height).toBeCloseTo((py - r0.top) / r0.height, 6);
      },
    ),
  );
});

test("changing the anchor does not move anything on screen", () => {
  const { index, layout } = setup(deepMap());
  let cam = fitNode(index, layout, ROOT, VP);
  const leaf = index.nodes.length - 1;
  // Six steps only: beyond that the root is too large for a root-relative camera to be exact.
  for (let i = 0; i < 6; i++) {
    const p = nodePlacement(cam, index, layout, leaf);
    const renormalised = normalizeAnchor(relativeToRoot(cam, index, layout), index, layout, VP);
    const again = nodePlacement(renormalised, index, layout, leaf);
    expect(renormalised.anchor).toBe(cam.anchor);
    expect(again.left).toBeCloseTo(p.left, 4);
    expect(again.width).toBeCloseTo(p.width, 4);
    cam = applyZoom(cam, index, layout, VP, p.left + p.width / 2, p.top + p.height / 2, 1.8);
  }
});

test("deep zoom keeps numbers viewport-sized, and zooming out is the reverse", () => {
  const { index, layout } = setup(deepMap(18));
  const leaf = index.nodes.length - 1;
  let cam = fitNode(index, layout, ROOT, VP);
  let steps = 0;
  for (; steps < 200; steps++) {
    // Bring the leaf to the centre of the view, then zoom about the centre.
    const p = nodePlacement(cam, index, layout, leaf);
    const centred = applyPan(
      cam,
      index,
      layout,
      VP,
      500 - (p.left + p.width / 2),
      300 - (p.top + p.height / 2),
    );
    const next = applyZoom(centred, index, layout, VP, 500, 300, 1.5);
    if (next === centred) break; // the zoom limit was reached
    cam = next;
    expect(Math.abs(cam.left)).toBeLessThanOrEqual(MAX_ANCHOR_WIDTH_PX);
    expect(cam.width).toBeLessThanOrEqual(MAX_ANCHOR_WIDTH_PX);
  }
  expect(steps).toBeLessThan(200);
  expect(cam.anchor).toBe(leaf);
  expect(index.depth[cam.anchor]).toBe(17);
  // The leaf fills the view and its numbers are small, although the root is wider than a 32-bit float can count pixels (2^24).
  const p = nodePlacement(cam, index, layout, leaf);
  expect(p.width).toBeLessThanOrEqual(MAX_LEAF_VIEW_FACTOR * 1000 + 1e-6);
  expect(nodePlacement(cam, index, layout, ROOT).width).toBeGreaterThan(2 ** 24);

  for (let i = 0; i < steps + 5; i++) cam = applyZoom(cam, index, layout, VP, 500, 300, 1 / 1.5);
  expect(cam.anchor).toBe(ROOT);
  const root = nodePlacement(cam, index, layout, ROOT);
  expect(Number.isFinite(root.left) && Number.isFinite(root.width)).toBe(true);
});

test("the map cannot be zoomed out below the minimum or panned out of view", () => {
  const { index, layout } = setup(shopMap());
  let cam = fitNode(index, layout, ROOT, VP);
  for (let i = 0; i < 50; i++) cam = applyZoom(cam, index, layout, VP, 500, 300, 0.5);
  const small = nodePlacement(cam, index, layout, ROOT);
  expect(Math.max(small.width / VP.width, small.height / VP.height)).toBeGreaterThanOrEqual(
    MIN_ROOT_VIEW_FRACTION - 1e-9,
  );
  for (let i = 0; i < 50; i++) cam = applyPan(cam, index, layout, VP, 10_000, 10_000);
  const moved = nodePlacement(cam, index, layout, ROOT);
  expect(moved.left).toBeLessThanOrEqual(VP.width * (1 - KEEP_IN_VIEW_FRACTION) + 1e-6);
  expect(moved.top).toBeLessThanOrEqual(VP.height * (1 - KEEP_IN_VIEW_FRACTION) + 1e-6);
  for (let i = 0; i < 50; i++) cam = applyPan(cam, index, layout, VP, -10_000, -10_000);
  const back = nodePlacement(cam, index, layout, ROOT);
  expect(back.left + back.width).toBeGreaterThanOrEqual(VP.width * KEEP_IN_VIEW_FRACTION - 1e-6);
  expect(back.top + back.height).toBeGreaterThanOrEqual(VP.height * KEEP_IN_VIEW_FRACTION - 1e-6);
});

test("panning moves every node by the same amount", () => {
  const { index, layout } = setup(shopMap());
  const cam = fitNode(index, layout, ROOT, VP);
  const d = index.ixById.get("a/b/d")!;
  const before = nodePlacement(cam, index, layout, d);
  const after = nodePlacement(applyPan(cam, index, layout, VP, 30, -20), index, layout, d);
  expect(after.left - before.left).toBeCloseTo(30, 9);
  expect(after.top - before.top).toBeCloseTo(-20, 9);
  expect(after.width).toBeCloseTo(before.width, 9);
});

test("zooming into the gap between two leaves stops long before the technical limit", () => {
  const index = buildIndex({
    version: 1,
    nodes: [{ id: "p" }, { id: "p/a", parentId: "p" }, { id: "p/b", parentId: "p" }],
  });
  const { layout } = computeLayout(index);
  let cam = fitNode(index, layout, ROOT, VP);
  for (let i = 0; i < 100; i++) {
    const a = nodePlacement(cam, index, layout, 1);
    const b = nodePlacement(cam, index, layout, 2);
    const gapX = (a.left + a.width + b.left) / 2;
    cam = applyZoom(cam, index, layout, VP, gapX, a.top + a.height / 2, 2);
  }
  // A leaf never becomes more than a few views wide, wherever the pointer is.
  expect(nodePlacement(cam, index, layout, 1).width).toBeLessThanOrEqual(
    MAX_STRADDLE_VIEW_FACTOR * 1000 + 1e-6,
  );
});

test("an unusable padding falls back to the default", () => {
  const { index, layout } = setup(shopMap());
  const expected = fitNode(index, layout, ROOT, VP);
  expect(fitNode(index, layout, ROOT, VP, Number.NaN)).toEqual(expected);
  expect(fitNode(index, layout, ROOT, VP, -1)).toEqual(expected);
});
