import { expect, test } from "bun:test";
import { fitNode, nodePlacement, normalizeAnchor } from "../../src/core/camera";
import { easeInOut, flightBetween } from "../../src/core/flight";
import { computeLayout } from "../../src/core/layout/compute";
import { buildIndex, lowestCommonAncestor, ROOT } from "../../src/core/tree";
import { deepMap, shopMap } from "../fixtures";

const VP = { width: 1000, height: 600 };

test("the common ancestor of two nodes", () => {
  const index = buildIndex(shopMap());
  const ix = (id: string) => index.ixById.get(id)!;
  expect(lowestCommonAncestor(index, ix("a/b/d"), ix("a/c"))).toBe(ix("a"));
  expect(lowestCommonAncestor(index, ix("a/b/d"), ix("a/b"))).toBe(ix("a/b"));
  expect(lowestCommonAncestor(index, ix("a/b/d"), ix("e"))).toBe(ROOT);
  expect(lowestCommonAncestor(index, ROOT, ix("e"))).toBe(ROOT);
});

test("easing starts at 0, ends at 1 and is symmetric", () => {
  expect(easeInOut(0)).toBe(0);
  expect(easeInOut(1)).toBe(1);
  expect(easeInOut(0.5)).toBeCloseTo(0.5, 12);
  expect(easeInOut(0.25) + easeInOut(0.75)).toBeCloseTo(1, 12);
  expect(easeInOut(-1)).toBe(0);
  expect(easeInOut(2)).toBe(1);
});

test("a flight starts at the start camera and ends exactly at the target", () => {
  const index = buildIndex(shopMap());
  const { layout } = computeLayout(index);
  const from = fitNode(index, layout, ROOT, VP);
  const to = fitNode(index, layout, index.ixById.get("a/b/d")!, VP);
  const flight = flightBetween(from, to, index, layout);
  expect(flight.at(0)).toBe(from);
  expect(flight.at(1)).toBe(to);
  expect(flight.durationMs).toBeGreaterThanOrEqual(250);
  expect(flight.durationMs).toBeLessThanOrEqual(900);
});

test("during a flight the scale grows steadily and one screen point stays fixed", () => {
  const index = buildIndex(shopMap());
  const { layout } = computeLayout(index);
  const d = index.ixById.get("a/b/d")!;
  const from = fitNode(index, layout, ROOT, VP);
  const to = fitNode(index, layout, d, VP);
  const flight = flightBetween(from, to, index, layout);
  const widths = [0, 0.25, 0.5, 0.75, 1].map(
    (t) => nodePlacement(flight.at(t), index, layout, d).width,
  );
  // Logarithmic interpolation: equal steps multiply the width by the same factor.
  const ratios = widths.slice(1).map((w, i) => w / widths[i]!);
  for (const r of ratios) expect(r).toBeCloseTo(ratios[0]!, 6);
  expect(ratios[0]!).toBeGreaterThan(1);
  // The fixed point: the same position relative to the node at the start and in the middle.
  const p0 = nodePlacement(from, index, layout, d);
  const p1 = nodePlacement(to, index, layout, d);
  const k = p1.width / p0.width;
  const fx = (p1.left - p0.left * k) / (1 - k);
  const mid = nodePlacement(flight.at(0.5), index, layout, d);
  expect((fx - mid.left) / mid.width).toBeCloseTo((fx - p0.left) / p0.width, 6);
});

test("a flight between views of the same scale moves in a straight line", () => {
  const index = buildIndex(shopMap());
  const { layout } = computeLayout(index);
  const from = fitNode(index, layout, ROOT, VP);
  const to = { ...from, left: from.left + 200, top: from.top - 100 };
  const mid = flightBetween(from, to, index, layout).at(0.5);
  expect(mid.left).toBeCloseTo(from.left + 100, 9);
  expect(mid.top).toBeCloseTo(from.top - 50, 9);
  expect(mid.width).toBeCloseTo(from.width, 9);
});

test("a flight twelve levels deep stays finite and normalises to small numbers", () => {
  const index = buildIndex(deepMap());
  const { layout } = computeLayout(index);
  const leaf = index.nodes.length - 1;
  const from = fitNode(index, layout, ROOT, VP);
  const to = fitNode(index, layout, leaf, VP);
  const flight = flightBetween(from, to, index, layout);
  for (const t of [0.1, 0.5, 0.9, 0.99]) {
    const camera = normalizeAnchor(flight.at(t), index, layout, VP);
    expect(Number.isFinite(camera.left) && Number.isFinite(camera.width)).toBe(true);
    expect(Math.abs(camera.left)).toBeLessThan(1e6);
  }
});
