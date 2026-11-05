import { expect, test } from "bun:test";
import { layeredLayout } from "../../src/core/layout/layered";
import type { LayoutRequest, SiblingLink } from "../../src/core/layout/strategy";

function run(count: number, links: Array<[number, number]>, hints: LayoutRequest["hints"] = {}) {
  const request: LayoutRequest = {
    targetRatio: 2,
    children: Array.from({ length: count }, () => ({ weight: 1, ratio: 1.6 })),
    links: links.map(([from, to]): SiblingLink => ({ from, to, weight: 1 })),
    hints,
  };
  const rects = layeredLayout(request);
  return Array.from({ length: count }, (_, i) => ({
    x: rects[i * 4]!,
    y: rects[i * 4 + 1]!,
    w: rects[i * 4 + 2]!,
    h: rects[i * 4 + 3]!,
  }));
}

function overlaps(a: { x: number; y: number; w: number; h: number }, b: typeof a) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

test("a chain flows in the direction of its links", () => {
  const r = run(4, [
    [0, 1],
    [1, 2],
    [2, 3],
  ]);
  expect(r[0]!.x).toBeLessThan(r[1]!.x);
  expect(r[1]!.x).toBeLessThan(r[2]!.x);
  expect(r[2]!.x).toBeLessThan(r[3]!.x);
  expect(new Set(r.map((p) => p.y)).size).toBe(1);
});

test("the direction hint turns the flow downwards", () => {
  const r = run(
    3,
    [
      [0, 1],
      [1, 2],
    ],
    { direction: "down" },
  );
  expect(r[0]!.y).toBeLessThan(r[1]!.y);
  expect(r[1]!.y).toBeLessThan(r[2]!.y);
});

test("a cycle is laid out without hanging, and nothing overlaps", () => {
  const r = run(4, [
    [0, 1],
    [1, 2],
    [2, 0],
    [2, 3],
    [3, 3],
  ]);
  for (let i = 0; i < r.length; i++) {
    expect(Number.isFinite(r[i]!.x) && Number.isFinite(r[i]!.y)).toBe(true);
    for (let j = i + 1; j < r.length; j++) expect(overlaps(r[i]!, r[j]!)).toBe(false);
  }
  expect(r[0]!.x).toBeLessThan(r[1]!.x); // the link that closes the cycle is the one ignored
});

test("ordering inside a layer removes a crossing", () => {
  // 0 and 1 are sources; 0 links to 3 and 1 links to 2. Keeping declared order (2 above 3)
  // would cross the two arrows, so the second layer is reordered.
  const r = run(4, [
    [0, 3],
    [1, 2],
  ]);
  expect(r[0]!.y).toBeLessThan(r[1]!.y);
  expect(r[3]!.y).toBeLessThan(r[2]!.y);
});

test("children without links are placed after the linked ones, without overlap", () => {
  const r = run(7, [[0, 1]]);
  for (let i = 0; i < r.length; i++)
    for (let j = i + 1; j < r.length; j++) expect(overlaps(r[i]!, r[j]!)).toBe(false);
  expect(Math.min(...r.slice(2).map((p) => p.x))).toBeGreaterThan(r[1]!.x);
});

test("the result is deterministic and ignores links to unknown children", () => {
  const links: Array<[number, number]> = [
    [0, 2],
    [1, 2],
    [2, 4],
    [3, 4],
    [0, 9],
  ];
  expect(run(5, links)).toEqual(run(5, links));
  expect(run(0, [])).toEqual([]);
});
