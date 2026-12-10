import { expect, test } from "bun:test";
import type { LayoutChild } from "../../src/core/layout/strategy";
import { treeLayout, treeParents } from "../../src/core/layout/tree";

const card: LayoutChild = { weight: 1, ratio: 1.6 };

test("a link makes its start the parent; the first parent wins and loops are not branches", () => {
  const links = [
    { from: 0, to: 1, weight: 1 },
    { from: 0, to: 2, weight: 1 },
    { from: 3, to: 2, weight: 1 }, // a second parent of 2: ignored
    { from: 2, to: 0, weight: 1 }, // would make 0 its own ancestor: ignored
    { from: 1, to: 1, weight: 1 }, // a loop: ignored
  ];
  expect(treeParents(4, links, false)).toEqual([-1, 0, 0, -1]);
  // Upward: links point to the parent ("extends").
  expect(
    treeParents(
      3,
      [
        { from: 1, to: 0 },
        { from: 2, to: 0 },
      ],
      true,
    ),
  ).toEqual([-1, 0, 0]);
});

/** The rectangles of a layout as records. */
function rects(out: Float64Array) {
  const list = [];
  for (let i = 0; i < out.length; i += 4) {
    list.push({ x: out[i]!, y: out[i + 1]!, w: out[i + 2]!, h: out[i + 3]! });
  }
  return list;
}

test("children lie below their parent, side by side, with the parent centred over them", () => {
  const out = treeLayout({
    targetRatio: 1.6,
    children: [card, card, card, card],
    links: [
      { from: 0, to: 1, weight: 1 },
      { from: 0, to: 2, weight: 1 },
      { from: 2, to: 3, weight: 1 },
    ],
    hints: { strategy: "tree" },
  });
  const [root, left, right, grandchild] = rects(out);
  expect(left!.y).toBeGreaterThan(root!.y + root!.h);
  expect(right!.y).toBe(left!.y);
  expect(left!.x + left!.w).toBeLessThan(right!.x); // no overlap
  const middle = (r: { x: number; w: number }) => r.x + r.w / 2;
  expect(middle(root!)).toBeCloseTo((middle(left!) + middle(right!)) / 2, 6);
  expect(grandchild!.y).toBeGreaterThan(right!.y + right!.h);
  expect(middle(grandchild!)).toBeCloseTo(middle(right!), 6);
});

test("with direction right the tree grows from the left; two roots stand side by side", () => {
  const out = treeLayout({
    targetRatio: 1.6,
    children: [card, card, card],
    links: [{ from: 0, to: 1, weight: 1 }],
    hints: { strategy: "tree", direction: "right" },
  });
  const [root, child, lonely] = rects(out);
  expect(child!.x).toBeGreaterThan(root!.x + root!.w);
  expect(child!.y).toBe(root!.y);
  // The second root is a tree of its own, beside the first one.
  expect(lonely!.y).toBeGreaterThan(root!.y + root!.h);
});
