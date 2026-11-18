import { expect, test } from "bun:test";
import {
  exitPoint,
  pointAlong,
  polylineLength,
  routeControl,
  routeOrthogonal,
} from "../../src/core/route";

/** Point of the curve at position t, for a control point used twice (as the renderer does). */
function curveAt(
  x0: number,
  y0: number,
  cx: number,
  cy: number,
  x1: number,
  y1: number,
  t: number,
) {
  const u = 1 - t;
  return [
    u * u * u * x0 + 3 * u * t * cx + t * t * t * x1,
    u * u * u * y0 + 3 * u * t * cy + t * t * t * y1,
  ];
}

function crosses(
  rect: number[],
  x0: number,
  y0: number,
  cx: number,
  cy: number,
  x1: number,
  y1: number,
) {
  for (let i = 0; i <= 50; i++) {
    const [x, y] = curveAt(x0, y0, cx, cy, x1, y1, i / 50);
    if (x! > rect[0]! && x! < rect[0]! + rect[2]! && y! > rect[1]! && y! < rect[1]! + rect[3]!)
      return true;
  }
  return false;
}

test("without obstacles the curve bows slightly to one side", () => {
  const [cx, cy] = routeControl(0, 0, 100, 0, [], 0, 0.08);
  expect(cx).toBeCloseTo(50, 9);
  expect(cy).toBeCloseTo(8, 9);
  // The opposite arrow bows to the other side, so the two do not lie on each other.
  expect(routeControl(100, 0, 0, 0, [], 0, 0.08)[1]).toBeCloseTo(-8, 9);
});

test("a card in the way is passed on the side that needs less bending", () => {
  // A card slightly above the middle of a horizontal line: the curve goes below it.
  const card = [130, -40, 60, 60];
  const [cx, cy] = routeControl(0, 0, 320, 0, card, 1, 0.08);
  expect(cy).toBeGreaterThan(20);
  expect(crosses(card, 0, 0, cx, cy, 320, 0)).toBe(false);
  // The same card slightly below: the curve goes above it.
  const lower = [130, -20, 60, 60];
  const [ux, uy] = routeControl(0, 0, 320, 0, lower, 1, 0.08);
  expect(uy).toBeLessThan(-20);
  expect(crosses(lower, 0, 0, ux, uy, 320, 0)).toBe(false);
});

test("cards that the line does not touch change nothing", () => {
  const plain = routeControl(0, 0, 300, 0, [], 0, 0.08);
  expect(routeControl(0, 0, 300, 0, [100, 60, 50, 50], 1, 0.08)).toEqual(plain); // far below
  expect(routeControl(0, 0, 300, 0, [-200, -20, 50, 40], 1, 0.08)).toEqual(plain); // before the start
  expect(routeControl(0, 0, 300, 0, [400, -20, 50, 40], 1, 0.08)).toEqual(plain); // after the end
});

test("of several cards in the way, the one that blocks most decides", () => {
  const cards = [100, -5, 30, 30, 180, -45, 60, 60];
  const [cx, cy] = routeControl(0, 0, 400, 0, cards, 2, 0.08);
  expect(crosses([180, -45, 60, 60], 0, 0, cx, cy, 400, 0)).toBe(false);
});

test("the bend is limited, and a line of no length is harmless", () => {
  const [, cy] = routeControl(0, 0, 100, 0, [20, -500, 60, 1000], 1, 0.08);
  expect(Math.abs(cy)).toBeLessThanOrEqual(60 + 1e-9);
  expect(routeControl(5, 5, 5, 5, [0, 0, 10, 10], 1, 0.08)).toEqual([5, 5]);
});

test("the exit point lies on the inset border, towards the outside point", () => {
  expect(exitPoint(500, 300, 5000, 300, 1000, 600, 20)).toEqual([980, 300]);
  expect(exitPoint(500, 300, 500, -900, 1000, 600, 20)).toEqual([500, 20]);
  const corner = exitPoint(500, 300, 5500, 3300, 1000, 600, 20)!;
  expect(corner[1]).toBeCloseTo(580, 9); // the bottom border is reached first
  expect(corner[0]).toBeCloseTo(500 + (280 * 5000) / 3000, 9);
  expect(exitPoint(-10, 300, 5000, 300, 1000, 600, 20)).toBeNull();
});

// ---- Right-angle routes ----------------------------------------------------------

/** True when every piece of the route is horizontal or vertical. */
function isRightAngled(points: number[]): boolean {
  for (let i = 2; i < points.length; i += 2) {
    if (points[i] !== points[i - 2] && points[i + 1] !== points[i - 1]) return false;
  }
  return true;
}

test("two cards side by side at the same height are joined by one straight piece", () => {
  const route = routeOrthogonal([0, 0, 100, 60], [200, 0, 100, 60], [], 0)!;
  expect(route).toEqual([100, 30, 200, 30]);
});

test("cards at different heights get three pieces that leave and enter on the facing sides", () => {
  const route = routeOrthogonal([0, 0, 100, 60], [300, 200, 100, 60], [], 0)!;
  expect(route).toHaveLength(8);
  expect(isRightAngled(route)).toBe(true);
  expect(route[0]).toBe(100); // leaves A on its right side
  expect(route[6]).toBe(300); // enters B on its left side
  expect(route[2]).toBe(200); // the middle piece is halfway
  // The ends sit towards the other card, not in the middle of the side.
  expect(route[1]).toBeGreaterThan(30);
  expect(route[1]).toBeLessThanOrEqual(50);
  expect(route[7]).toBeLessThan(230);
});

test("cards above each other are routed vertically, and backwards routes work", () => {
  const down = routeOrthogonal([0, 0, 100, 60], [40, 200, 100, 60], [], 0)!;
  expect(isRightAngled(down)).toBe(true);
  expect(down[1]).toBe(60); // leaves A at the bottom
  expect(down[down.length - 1]).toBe(200); // enters B at the top
  const left = routeOrthogonal([300, 0, 100, 60], [0, 150, 100, 60], [], 0)!;
  expect(left[0]).toBe(300); // leaves A on its left side
  expect(left[left.length - 2]).toBe(100); // enters B on its right side
});

test("the middle piece moves away from a card in its way", () => {
  const card = [180, 60, 40, 140]; // exactly where the middle piece would go
  const route = routeOrthogonal([0, 0, 100, 60], [300, 200, 100, 60], card, 1)!;
  expect(route[2]).not.toBe(200);
  for (let i = 2; i < route.length; i += 2) {
    const [x0, y0, x1, y1] = [route[i - 2]!, route[i - 1]!, route[i]!, route[i + 1]!];
    const crosses =
      Math.min(x0, x1) < 220 &&
      Math.max(x0, x1) > 180 &&
      Math.min(y0, y1) < 200 &&
      Math.max(y0, y1) > 60;
    expect(crosses).toBe(false);
  }
});

test("a lane shifts the route sideways, so opposite arrows do not lie on each other", () => {
  const there = routeOrthogonal([0, 0, 100, 60], [200, 0, 100, 60], [], 0, 4)!;
  const back = routeOrthogonal([200, 0, 100, 60], [0, 0, 100, 60], [], 0, -4)!;
  expect(there[1]).toBe(34);
  expect(back[1]).toBe(26);
});

test("cards that overlap or nearly touch have no right-angle route", () => {
  expect(routeOrthogonal([0, 0, 100, 60], [50, 30, 100, 60], [], 0)).toBeNull();
  expect(routeOrthogonal([0, 0, 100, 60], [105, 0, 100, 60], [], 0)).toBeNull();
});

test("a point along a line through corners", () => {
  const line = [0, 0, 100, 0, 100, 50];
  expect(polylineLength(line)).toBe(150);
  expect(pointAlong(line, 0)).toEqual([0, 0]);
  expect(pointAlong(line, 0.5)).toEqual([75, 0]);
  expect(pointAlong(line, 0.8)).toEqual([100, 20]);
  expect(pointAlong(line, 1)).toEqual([100, 50]);
  expect(pointAlong([5, 5], 0.5)).toEqual([5, 5]);
});
