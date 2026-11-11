import { expect, test } from "bun:test";
import { exitPoint, routeControl } from "../../src/core/route";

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
