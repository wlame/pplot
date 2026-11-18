import { expect, test } from "bun:test";
import { CENTRE_INSET, centreBox, inCentre, touchesCentre } from "../../src/core/centre";

const VP = { width: 1000, height: 600 };

test("the centre is the view without 15% along every border", () => {
  expect(CENTRE_INSET).toBe(0.15);
  expect(centreBox(VP)).toEqual({ x: 150, y: 90, w: 700, h: 420 });
});

test("a point is in the centre or not", () => {
  expect(inCentre(500, 300, VP)).toBe(true);
  expect(inCentre(150, 90, VP)).toBe(true); // the border of the centre counts
  expect(inCentre(149, 300, VP)).toBe(false);
  expect(inCentre(500, 511, VP)).toBe(false);
  expect(inCentre(-50, 300, VP)).toBe(false);
});

test("another inset can be given, and unusable insets are limited", () => {
  expect(centreBox(VP, 0.25)).toEqual({ x: 250, y: 150, w: 500, h: 300 });
  expect(centreBox(VP, 0)).toEqual({ x: 0, y: 0, w: 1000, h: 600 });
  expect(centreBox(VP, 0.9).w).toBe(0); // more than half leaves nothing
  expect(centreBox(VP, -1)).toEqual({ x: 0, y: 0, w: 1000, h: 600 });
});

test("a rectangle touches the centre when any part of it lies there", () => {
  expect(touchesCentre(0, 0, 160, 100, VP)).toBe(true); // its corner reaches the centre
  expect(touchesCentre(0, 0, 100, 600, VP)).toBe(false); // a strip along the left border
  expect(touchesCentre(-500, -500, 2000, 2000, VP)).toBe(true); // it covers the whole view
  expect(touchesCentre(900, 300, 50, 50, VP)).toBe(false);
});
