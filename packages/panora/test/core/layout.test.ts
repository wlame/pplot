import { expect, test } from "bun:test";
import fc from "fast-check";
import { DEFAULT_CONFIG } from "../../src/core/config";
import { CARD_RATIO, CONTENT_BOX } from "../../src/core/geometry";
import {
  computeLayout,
  contentWeight,
  type LayoutTable,
  layoutFromJson,
  layoutToJson,
  resolveLayout,
} from "../../src/core/layout/compute";
import { chooseColumnCount } from "../../src/core/layout/grid";
import { buildIndex, childrenOf, type MapIndex, ROOT } from "../../src/core/tree";
import type { Rect4 } from "../../src/core/types";
import { arbMap } from "../arbitraries";
import { n, shopMap } from "../fixtures";

const rect = (t: LayoutTable, ix: number) => Array.from(t.rects.subarray(ix * 4, ix * 4 + 4));

/** Throws a readable error when any container of the layout breaks a containment rule. */
function expectValidContainers(index: MapIndex, layout: LayoutTable) {
  const EPS = 1e-9;
  for (let parent = ROOT; parent < index.nodes.length; parent++) {
    const kids = childrenOf(index, parent);
    const box = parent === ROOT ? { x: 0, y: 0, w: 1, h: 1 } : CONTENT_BOX;
    for (const a of kids) {
      const [x, y, w, h] = rect(layout, a) as Rect4;
      const ok =
        [x, y, w, h].every(Number.isFinite) &&
        w > 0 &&
        x >= box.x - EPS &&
        x + w <= box.x + box.w + EPS &&
        y >= box.y - EPS &&
        y + h <= box.y + box.h + EPS;
      if (!ok) throw new Error(`node ${index.nodes[a]!.id} leaves its box: ${[x, y, w, h]}`);
      // A card inside a card keeps the card ratio, so its two fractions are equal.
      const shape = parent === ROOT ? (w * layout.rootRatio) / h - CARD_RATIO : w - h;
      if (Math.abs(shape) > EPS) throw new Error(`node ${index.nodes[a]!.id} lost the card ratio`);
      for (const b of kids) {
        if (b <= a) continue;
        const [bx, by, bw, bh] = rect(layout, b) as Rect4;
        const apart =
          x + w <= bx + EPS || bx + bw <= x + EPS || y + h <= by + EPS || by + bh <= y + EPS;
        if (!apart) throw new Error(`${index.nodes[a]!.id} overlaps ${index.nodes[b]!.id}`);
      }
    }
  }
}

test("children stay inside the content box, keep the card ratio and do not overlap", () => {
  fc.assert(
    fc.property(arbMap(), (map) => {
      const index = buildIndex(map);
      expectValidContainers(index, computeLayout(index).layout);
    }),
  );
});

test.each([[1], [2], [7], [300]])("a container with %i children is laid out validly", (count) => {
  const nodes = [n("p"), ...Array.from({ length: count }, (_, i) => n(`p/c${i}`))];
  const index = buildIndex({ version: 1, nodes });
  expectValidContainers(index, computeLayout(index).layout);
});

test("an empty map has a layout with the card ratio as root shape", () => {
  const { layout, problems } = computeLayout(buildIndex({ version: 1, nodes: [] }));
  expect(layout.rootRatio).toBe(CARD_RATIO);
  expect(layout.rects.length).toBe(0);
  expect(problems).toEqual([]);
});

test("a single child is at most half as wide as its container", () => {
  const index = buildIndex({ version: 1, nodes: [n("p"), n("p/only")] });
  expect(rect(computeLayout(index).layout, 1)[2]).toBeLessThanOrEqual(
    DEFAULT_CONFIG.layout.maxChildWidth + 1e-9,
  );
});

test("zero, negative and NaN weights behave as weight 1", () => {
  const plain = buildIndex({ version: 1, nodes: [n("p"), n("p/a"), n("p/b")] });
  const odd = buildIndex({
    version: 1,
    nodes: [n("p"), n("p/a", { weight: 0 }), n("p/b", { weight: Number.NaN })],
  });
  expect(Array.from(computeLayout(odd).layout.rects)).toEqual(
    Array.from(computeLayout(plain).layout.rects),
  );
});

test("weight 4 doubles a card's width and the scale is clamped to 2", () => {
  const index = buildIndex({
    version: 1,
    nodes: [n("p"), n("p/a"), n("p/b", { weight: 4 }), n("p/c", { weight: 400 })],
  });
  const { layout } = computeLayout(index);
  expect(rect(layout, 2)[2]! / rect(layout, 1)[2]!).toBeCloseTo(2, 9);
  expect(rect(layout, 3)[2]! / rect(layout, 1)[2]!).toBeCloseTo(2, 9);
});

test("the columns hint fixes the column count in declared order", () => {
  const kids = ["a", "b", "c", "d"].map((k) => n(`p/${k}`));
  const index = buildIndex({ version: 1, nodes: [n("p", { layout: { columns: 2 } }), ...kids] });
  const { layout } = computeLayout(index);
  const [a, b, c] = [rect(layout, 1), rect(layout, 2), rect(layout, 3)];
  expect(b[1]).toBeCloseTo(a[1]!, 9); // b is in the first row
  expect(b[0]).toBeGreaterThan(a[0]!); // to the right of a
  expect(c[0]).toBeCloseTo(a[0]!, 9); // c starts the second row
  expect(c[1]).toBeGreaterThan(a[1]!);
});

test("the column count follows the target shape and ties go to fewer columns", () => {
  // Square cells without gaps: 4 cells fit a square target best as 2 by 2.
  expect(chooseColumnCount(4, 1, 1, 0, 1)).toBe(2);
  expect(chooseColumnCount(4, 1, 1, 0, 10)).toBe(4);
  expect(chooseColumnCount(4, 1, 1, 0, 0.1)).toBe(1);
  // 2 cells, target 1: one column (ratio 0.5) and two columns (ratio 2) are equally far.
  expect(chooseColumnCount(2, 1, 1, 0, 1)).toBe(1);
});

test("layout is deterministic", () => {
  fc.assert(
    fc.property(arbMap(), (map) => {
      const first = computeLayout(buildIndex(map)).layout;
      const second = computeLayout(buildIndex(structuredClone(map))).layout;
      expect(Array.from(second.rects)).toEqual(Array.from(first.rects));
    }),
  );
});

test("adding a node changes rectangles only among its new siblings", () => {
  const before = buildIndex(shopMap());
  const grown = shopMap();
  grown.nodes.push(n("a/b/new"));
  const after = buildIndex(grown);
  const [l1, l2] = [computeLayout(before).layout, computeLayout(after).layout];
  for (const id of ["a", "a/b", "a/c", "e"]) {
    expect(rect(l2, after.ixById.get(id)!)).toEqual(rect(l1, before.ixById.get(id)!));
  }
});

test("an unknown strategy name is a warning and grid is used", () => {
  const index = buildIndex({
    version: 1,
    nodes: [n("p", { layout: { strategy: "nope" } }), n("p/a")],
  });
  const { problems } = computeLayout(index);
  expect(problems.map((p) => [p.severity, p.code, p.nodeId])).toEqual([
    ["warning", "unknown-layout", "p"],
  ]);
});

test("layout survives a JSON round trip, and a broken stored layout is recomputed", () => {
  const map = shopMap();
  const index = buildIndex(map);
  const { layout } = computeLayout(index);
  const json = layoutToJson(index, layout);
  expect(Array.from(layoutFromJson(index, json)!.rects)).toEqual(Array.from(layout.rects));
  expect(resolveLayout(index, { ...map, layout: json }).problems).toEqual([]);
  delete json.rects["a/c"];
  expect(layoutFromJson(index, json)).toBeNull();
  const resolved = resolveLayout(index, { ...map, layout: json });
  expect(resolved.problems.map((p) => p.code)).toEqual(["bad-layout"]);
  expect(Array.from(resolved.layout.rects)).toEqual(Array.from(layout.rects));
});

test.each([
  [
    "a rectangle outside its parent",
    (j: { rects: Record<string, number[]> }) => (j.rects.a = [0.9, 0, 0.5, 0.5]),
  ],
  [
    "a non-finite value",
    (j: { rects: Record<string, number[]> }) => (j.rects.a = [0, 0, Number.NaN, 0.5]),
  ],
  ["a wrong root ratio", (j: { rootRatio: number }) => (j.rootRatio = 0)],
])("a stored layout with %s is rejected", (_name, breakIt) => {
  const index = buildIndex(shopMap());
  const json = layoutToJson(index, computeLayout(index).layout);
  // biome-ignore lint/suspicious/noExplicitAny: the test deliberately corrupts the data
  breakIt(json as any);
  expect(layoutFromJson(index, json)).toBeNull();
});

test("a stored layout whose cards have the wrong shape is rejected", () => {
  const index = buildIndex(shopMap());
  const json = layoutToJson(index, computeLayout(index).layout);
  const [x, y, w] = json.rects["a/b"]!;
  json.rects["a/b"] = [x, y, w, w / 4]; // inside the parent, but four times too flat
  expect(layoutFromJson(index, json)).toBeNull();
  const top = layoutToJson(index, computeLayout(index).layout);
  top.rootRatio = top.rootRatio * 2; // every top-level card now has the wrong shape
  expect(layoutFromJson(index, top)).toBeNull();
});

test("a node with the id __proto__ survives the JSON round trip of a layout", () => {
  const index = buildIndex({ version: 1, nodes: [n("__proto__"), n("constructor")] });
  const { layout } = computeLayout(index);
  const json = JSON.parse(JSON.stringify(layoutToJson(index, layout)));
  expect(Object.keys(json.rects).sort()).toEqual(["__proto__", "constructor"]);
  expect(Array.from(layoutFromJson(index, json)!.rects)).toEqual(Array.from(layout.rects));
});

test("the default weight grows in steps with the content and has a limit", () => {
  expect(contentWeight(0)).toBe(1);
  expect(contentWeight(1)).toBe(1.5);
  expect(contentWeight(2)).toBe(1.5);
  expect(contentWeight(3)).toBe(2);
  expect(contentWeight(7)).toBe(2.5);
  expect(contentWeight(100_000)).toBe(4);
});

test("a container with content is larger than a plain card beside it, and a written weight wins", () => {
  const nodes = [
    n("p"),
    n("p/big"),
    ...Array.from({ length: 7 }, (_, i) => n(`p/big/c${i}`)),
    n("p/small"),
  ];
  const index = buildIndex({ version: 1, nodes });
  const { layout } = computeLayout(index);
  const big = rect(layout, index.ixById.get("p/big")!)[2]!;
  const small = rect(layout, index.ixById.get("p/small")!)[2]!;
  expect(big / small).toBeCloseTo(Math.sqrt(2.5), 9); // seven inner nodes: weight 2.5
  nodes[1] = n("p/big", { weight: 1 });
  const fixed = buildIndex({ version: 1, nodes });
  const again = computeLayout(fixed).layout;
  expect(rect(again, 1)[2]! / rect(again, fixed.ixById.get("p/small")!)[2]!).toBeCloseTo(1, 9);
});

test("adding a node leaves the inner layout of every other container unchanged", () => {
  const base = [n("x"), n("x/1"), n("x/2"), n("y"), n("y/1")];
  const before = buildIndex({ version: 1, nodes: base });
  const after = buildIndex({ version: 1, nodes: [...base, n("y/2"), n("y/3"), n("y/4")] });
  const [l1, l2] = [computeLayout(before).layout, computeLayout(after).layout];
  for (const id of ["x/1", "x/2"]) {
    expect(rect(l2, after.ixById.get(id)!)).toEqual(rect(l1, before.ixById.get(id)!));
  }
});

test("in a grid, a column is only as wide as its own widest card", () => {
  // Four cards in two columns: the large card is in the first column only.
  const kids = [n("p/a", { weight: 4 }), n("p/b"), n("p/c"), n("p/d")];
  const index = buildIndex({ version: 1, nodes: [n("p", { layout: { columns: 2 } }), ...kids] });
  const { layout } = computeLayout(index);
  const [a, b, c, d] = [rect(layout, 1), rect(layout, 2), rect(layout, 3), rect(layout, 4)];
  const gapTop = b[0]! - (a[0]! + a[2]!); // space between a and b in the first row
  const gapBottom = d[0]! - (c[0]! + c[2]!);
  // "c" is centred under the wide "a", so it is further from "d" than "a" is from "b".
  expect(gapBottom).toBeGreaterThan(gapTop);
  // The second column is as wide as a plain card: "b" and "d" start at the same position.
  expect(b[0]).toBeCloseTo(d[0]!, 9);
  expect(b[2]).toBeCloseTo(a[2]! / 2, 9);
});
