import { expect, test } from "bun:test";
import { PointerTracker, WHEEL_STEP_CAP, wheelZoomFactor } from "../../src/viewer/gestures";

test("wheel up zooms in and wheel down zooms out by the inverse", () => {
  expect(wheelZoomFactor(-100, 0, false)).toBeCloseTo(2 ** 0.2, 9);
  expect(wheelZoomFactor(100, 0, false) * wheelZoomFactor(-100, 0, false)).toBeCloseTo(1, 9);
});

test("line mode and pinch are scaled, and one event is capped", () => {
  expect(wheelZoomFactor(-3, 1, false)).toBeCloseTo(2 ** 0.15, 9);
  expect(wheelZoomFactor(-10, 0, true)).toBeCloseTo(2 ** 0.2, 9);
  expect(wheelZoomFactor(-100_000, 0, false)).toBeCloseTo(2 ** WHEEL_STEP_CAP, 9);
  expect(wheelZoomFactor(100_000, 0, false)).toBeCloseTo(2 ** -WHEEL_STEP_CAP, 9);
  expect(wheelZoomFactor(Number.NaN, 0, false)).toBe(1);
  expect(wheelZoomFactor(-100, 99, false)).toBeCloseTo(2 ** 0.2, 9); // unknown mode: pixels
});

test("a small movement is a click and reports no pan", () => {
  const t = new PointerTracker();
  t.down(1, 100, 100);
  expect(t.move(1, 102, 101)).toBeNull();
  expect(t.up(1)).toEqual({ wasClick: true });
  expect(t.activeCount).toBe(0);
});

test("a drag pans by the movement after the threshold and is not a click", () => {
  const t = new PointerTracker();
  t.down(1, 100, 100);
  expect(t.move(1, 110, 100)).toEqual({ kind: "pan", dx: 10, dy: 0 });
  expect(t.move(1, 115, 108)).toEqual({ kind: "pan", dx: 5, dy: 8 });
  expect(t.up(1)).toEqual({ wasClick: false });
});

test("two pointers pinch about their midpoint", () => {
  const t = new PointerTracker();
  t.down(1, 100, 100);
  t.down(2, 200, 100);
  expect(t.move(2, 300, 100)).toEqual({ kind: "zoom", factor: 2, px: 200, py: 100, dx: 50, dy: 0 });
  expect(t.up(2)).toEqual({ wasClick: false });
  expect(t.move(1, 100, 130)).toEqual({ kind: "pan", dx: 0, dy: 30 }); // no jump when a finger lifts
  expect(t.up(1)).toEqual({ wasClick: false });
});

test("unknown pointers, a third pointer and cancelled pointers are ignored", () => {
  const t = new PointerTracker();
  expect(t.move(9, 1, 1)).toBeNull();
  expect(t.up(9)).toEqual({ wasClick: false });
  t.down(1, 0, 0);
  t.down(2, 10, 0);
  t.down(3, 20, 0);
  expect(t.activeCount).toBe(2);
  t.cancel(1);
  t.cancel(2);
  expect(t.activeCount).toBe(0);
});

test("two pointers at the same position do not divide by zero", () => {
  const t = new PointerTracker();
  t.down(1, 50, 50);
  t.down(2, 50, 50);
  const out = t.move(2, 60, 50);
  expect(out).toEqual({ kind: "zoom", factor: 1, px: 55, py: 50, dx: 5, dy: 0 });
});
