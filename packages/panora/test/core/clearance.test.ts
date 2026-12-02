import { expect, test } from "bun:test";
import { type ScreenBox, moveClear, overlaps } from "../../src/core/clearance";

const VIEW = { width: 800, height: 600 };
const box = (left: number, top: number, width = 100, height = 20): ScreenBox => ({
  left,
  top,
  width,
  height,
});

test("overlaps is true for shared area and false for boxes that only touch", () => {
  expect(overlaps(box(0, 0), box(50, 10))).toBe(true);
  expect(overlaps(box(0, 0), box(100, 0))).toBe(false); // touching sides
  expect(overlaps(box(0, 0), box(0, 20))).toBe(false); // touching top and bottom
});

test("moveClear keeps a box that overlaps nothing in its place", () => {
  const label = box(400, 4);
  expect(moveClear(label, [box(0, 0, 300, 120)], "x", VIEW, 4)).toBe(label);
});

test("moveClear slides a label on the top edge past the toolbar, to the nearer side", () => {
  // The toolbar covers 12..300; the label starts at 250, so its right side is nearer.
  const moved = moveClear(box(250, 4), [box(12, 0, 288, 120)], "x", VIEW, 4);
  expect(moved).toEqual(box(304, 4));
});

test("moveClear moves a label on the side edge up or down, not sideways", () => {
  const panel = box(480, 12, 320, 300);
  const moved = moveClear(box(696, 200), [panel], "y", VIEW, 4);
  expect(moved).toEqual(box(696, 316));
});

test("moveClear skips a place that lies under another obstacle", () => {
  const search = box(12, 12, 260, 32);
  const perspectives = box(280, 12, 200, 32);
  // Right of the search box is the perspectives menu, so the label goes right of that.
  const moved = moveClear(box(200, 16), [search, perspectives], "x", VIEW, 4);
  expect(moved.left).toBe(484);
});

test("moveClear leaves the box in place when no free place fits in the view", () => {
  const label = box(300, 4);
  const wall = box(0, 0, 800, 60);
  expect(moveClear(label, [wall], "x", VIEW, 4)).toBe(label);
});
