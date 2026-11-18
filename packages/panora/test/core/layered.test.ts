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

function shape(r: Array<{ x: number; y: number; w: number; h: number }>) {
  const width = Math.max(...r.map((p) => p.x + p.w)) - Math.min(...r.map((p) => p.x));
  const height = Math.max(...r.map((p) => p.y + p.h)) - Math.min(...r.map((p) => p.y));
  return width / height;
}

test("a layer that is much too long is split into columns, and the picture fits the space better", () => {
  // Twelve sources that all link to one target: one layer of twelve and one of one.
  const links = Array.from({ length: 12 }, (_, i): [number, number] => [i, 12]);
  const r = run(13, links);
  const columnsOfSources = new Set(r.slice(0, 12).map((p) => p.x)).size;
  expect(columnsOfSources).toBeGreaterThan(1);
  // Target ratio 2: one column of twelve would have a ratio near 0.3.
  expect(shape(r)).toBeGreaterThan(1);
  expect(shape(r)).toBeLessThan(4);
  // Every source is still before the target in the flow direction.
  for (const source of r.slice(0, 12)) expect(source.x).toBeLessThan(r[12]!.x);
  for (let i = 0; i < r.length; i++)
    for (let j = i + 1; j < r.length; j++) expect(overlaps(r[i]!, r[j]!)).toBe(false);
});

test("a long chain turns downwards in a tall space, unless a hint fixes the direction", () => {
  const chain: Array<[number, number]> = [
    [0, 1],
    [1, 2],
    [2, 3],
    [3, 4],
    [4, 5],
  ];
  const request = (hints: LayoutRequest["hints"]): LayoutRequest => ({
    targetRatio: 0.5,
    children: Array.from({ length: 6 }, () => ({ weight: 1, ratio: 1.6 })),
    links: chain.map(([from, to]): SiblingLink => ({ from, to, weight: 1 })),
    hints,
  });
  const free = layeredLayout(request({}));
  expect(free[1 * 4 + 1]!).toBeGreaterThan(free[1]!); // the second card is below the first
  const fixed = layeredLayout(request({ direction: "right" }));
  expect(fixed[1 * 4]!).toBeGreaterThan(fixed[0]!); // the second card is right of the first
});

test("a small graph that already fits is left in its plain arrangement", () => {
  const r = run(4, [
    [0, 1],
    [1, 2],
    [2, 3],
  ]);
  expect(new Set(r.map((p) => p.y)).size).toBe(1);
});

test("a long flow wraps into bands, and a short one stays in one line", () => {
  const chain = (length: number) =>
    Array.from({ length: length - 1 }, (_, i): [number, number] => [i, i + 1]);
  const long = run(6, chain(6));
  // Six steps in a space twice as wide as high: two bands of three.
  const rowsOfLong = [...new Set(long.map((p) => p.y))].sort((a, b) => a - b);
  expect(rowsOfLong).toHaveLength(2);
  expect(long.slice(0, 3).every((p) => p.y === rowsOfLong[0])).toBe(true);
  expect(long.slice(3).every((p) => p.y === rowsOfLong[1])).toBe(true);
  expect(long[0]!.x).toBeLessThan(long[1]!.x); // inside a band the flow still runs forward
  expect(long[3]!.x).toBeLessThan(long[4]!.x);
  expect(shape(long)).toBeLessThan(shape(run(6, chain(6), { direction: "right" })) + 1e-9);
  for (let i = 0; i < long.length; i++)
    for (let j = i + 1; j < long.length; j++) expect(overlaps(long[i]!, long[j]!)).toBe(false);
  const short = run(4, chain(4));
  expect(new Set(short.map((p) => p.y)).size).toBe(1);
});

test("layers take only the room of their own cards", () => {
  const request: LayoutRequest = {
    targetRatio: 6,
    children: [
      { weight: 4, ratio: 1.6 },
      { weight: 1, ratio: 1.6 },
      { weight: 1, ratio: 1.6 },
    ],
    links: [
      { from: 0, to: 1, weight: 1 },
      { from: 1, to: 2, weight: 1 },
    ],
    hints: { direction: "right" },
  };
  const r = layeredLayout(request);
  const gap01 = r[4]! - (r[0]! + r[2]!);
  const gap12 = r[8]! - (r[4]! + r[6]!);
  // The space after the large first card is the same as between the two small ones.
  expect(gap01).toBeCloseTo(gap12, 9);
});

test("the gap between two layers grows with the number of arrows through it, up to a limit", () => {
  // Three layers in a row: one arrow from the first to the second layer, four from the
  // second to the third.
  const request = (linkPairs: Array<[number, number]>): LayoutRequest => ({
    targetRatio: 10,
    children: Array.from({ length: 6 }, () => ({ weight: 1, ratio: 1.6 })),
    links: linkPairs.map(([from, to]): SiblingLink => ({ from, to, weight: 1 })),
    hints: { direction: "right" },
  });
  const r = layeredLayout(
    request([
      [0, 1],
      [1, 2],
      [1, 3],
      [1, 4],
      [1, 5],
    ]),
  );
  const quietGap = r[1 * 4]! - (r[0]! + r[2]!); // between layer one and layer two
  const busyGap = r[2 * 4]! - (r[1 * 4]! + r[1 * 4 + 2]!); // between layer two and layer three
  expect(quietGap).toBeCloseTo(1.6 * (0.22 + 0.045), 9);
  expect(busyGap).toBeCloseTo(1.6 * (0.22 + 4 * 0.045), 9);
  expect(busyGap).toBeGreaterThan(quietGap);
  // Twenty arrows through one gap: the gap stops at the limit.
  const many = Array.from({ length: 20 }, (_, i): [number, number] => [0, 1 + (i % 5)]);
  const wide = layeredLayout(request(many));
  const widest = wide[1 * 4]! - (wide[0]! + wide[2]!);
  expect(widest).toBeCloseTo(1.6 * 0.45, 9);
});

test("an arrow that skips a layer widens every gap it passes", () => {
  const request: LayoutRequest = {
    targetRatio: 10,
    children: Array.from({ length: 3 }, () => ({ weight: 1, ratio: 1.6 })),
    links: [
      { from: 0, to: 1, weight: 1 },
      { from: 1, to: 2, weight: 1 },
      { from: 0, to: 2, weight: 1 }, // passes both gaps
    ],
    hints: { direction: "right" },
  };
  const r = layeredLayout(request);
  const first = r[1 * 4]! - (r[0]! + r[2]!);
  const second = r[2 * 4]! - (r[1 * 4]! + r[1 * 4 + 2]!);
  expect(first).toBeCloseTo(1.6 * (0.22 + 2 * 0.045), 9);
  expect(second).toBeCloseTo(first, 9);
});
