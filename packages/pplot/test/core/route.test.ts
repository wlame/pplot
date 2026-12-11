import { expect, test } from "bun:test";
import {
  exitPoint,
  LANE_SPACING_PX,
  PORT_SPACING_PX,
  partsInside,
  pointAlong,
  polylineLength,
  routeControl,
  routeOrthogonal,
  routeSides,
  separateLanes,
  spreadPorts,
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

// ---- Ports and lanes ---------------------------------------------------------------

test("the sides of a route follow the position of the cards", () => {
  expect(routeSides([0, 0, 100, 60], [300, 20, 100, 60])).toEqual({ from: "right", to: "left" });
  expect(routeSides([300, 0, 100, 60], [0, 20, 100, 60])).toEqual({ from: "left", to: "right" });
  expect(routeSides([0, 0, 100, 60], [20, 200, 100, 60])).toEqual({ from: "bottom", to: "top" });
  expect(routeSides([0, 200, 100, 60], [20, 0, 100, 60])).toEqual({ from: "top", to: "bottom" });
  expect(routeSides([0, 0, 100, 60], [50, 30, 100, 60])).toBeNull();
});

test("ends on one side are spread around the middle, a fixed distance apart", () => {
  expect(spreadPorts(0, 100, 1)).toEqual([50]);
  expect(spreadPorts(0, 100, 3)).toEqual([50 - PORT_SPACING_PX, 50, 50 + PORT_SPACING_PX]);
  expect(spreadPorts(0, 100, 0)).toEqual([]);
  // Too many ends for the side: they are squeezed evenly and stay inside the margins.
  const many = spreadPorts(0, 60, 20);
  expect(many[0]).toBeCloseTo(10, 9);
  expect(many[19]).toBeCloseTo(50, 9);
});

test("fixed ports are used as given, so two arrows from one side leave at different points", () => {
  const a: [number, number, number, number] = [0, 0, 100, 100];
  const upper = routeOrthogonal(a, [300, -200, 100, 60], [], 0, 0, { from: 40, to: -170 })!;
  const lower = routeOrthogonal(a, [300, 240, 100, 60], [], 0, 0, { from: 60, to: 270 })!;
  expect(upper[1]).toBe(40);
  expect(lower[1]).toBe(60);
  expect(upper[upper.length - 1]).toBe(-170);
});

test("middle pieces that would lie on each other are moved into lanes side by side", () => {
  // Two routes with the same vertical middle piece at x = 200, over the same stretch.
  const first = [100, 40, 200, 40, 200, 200, 300, 200];
  const second = [100, 60, 200, 60, 200, 220, 300, 220];
  // A third one at the same x but over a different stretch: it does not clash.
  const third = [100, 400, 200, 400, 200, 500, 300, 500];
  separateLanes([first, second, null, third]);
  expect(first[2]).toBe(200);
  expect(second[2]).toBe(200 + LANE_SPACING_PX);
  expect(second[4]).toBe(second[2]); // the piece stays vertical
  expect(third[2]).toBe(200);
});

test("lanes alternate to both sides and never leave the route's own span", () => {
  const routes = Array.from({ length: 5 }, (_, i) => [
    100,
    40 + i,
    200,
    40 + i,
    200,
    200 + i,
    300,
    200 + i,
  ]);
  separateLanes(routes);
  const positions = routes.map((r) => r[2]!);
  expect(new Set(positions).size).toBe(5);
  expect(positions).toEqual([200, 206, 194, 212, 188]);
  for (const x of positions) {
    expect(x).toBeGreaterThan(100);
    expect(x).toBeLessThan(300);
  }
  // Horizontal middle pieces are separated the same way.
  const flat = [
    [40, 100, 40, 200, 200, 200, 200, 300],
    [60, 100, 60, 200, 220, 200, 220, 300],
  ];
  separateLanes(flat);
  expect(flat[1]![3]).toBe(200 + LANE_SPACING_PX);
});

test("the parts of a line inside a card are found, for any direction of the line", () => {
  const card = [100, 100, 200, 100]; // from 100,100 to 300,200
  // A right-angle line: in from the left, down inside the card, out through the bottom.
  expect(partsInside([0, 150, 250, 150, 250, 400], card, 1)).toEqual([
    100, 150, 250, 150, 250, 150, 250, 200,
  ]);
  // A slanted line from corner to corner of a square of 400.
  const slanted = partsInside([0, 0, 400, 400], [100, 100, 100, 100], 1);
  expect(slanted.map((v) => Math.round(v))).toEqual([100, 100, 200, 200]);
  // Two cards: one part for each.
  expect(partsInside([0, 150, 900, 150], [...card, 500, 100, 100, 100], 2)).toEqual([
    100, 150, 300, 150, 500, 150, 600, 150,
  ]);
});

test("a line beside a card, along its border, or only across a corner has no part inside", () => {
  const card = [100, 100, 200, 100];
  expect(partsInside([0, 50, 900, 50], card, 1)).toEqual([]);
  expect(partsInside([0, 100, 900, 100], card, 1)).toEqual([]);
  expect(partsInside([300, 0, 300, 900], card, 1)).toEqual([]);
  // Three pixels across the corner: shorter than the smallest part that counts.
  expect(partsInside([98, 0, 98, 400, 103, 198, 103, 400], card, 1, 4)).toEqual([]);
  expect(partsInside([], card, 1)).toEqual([]);
});

test("every inner piece of a longer route can move into a lane, within the room it is given", () => {
  // Two routes of five pieces that share their long piece at y = 200.
  const one = [0, 0, 0, 100, 50, 100, 50, 200, 400, 200, 400, 300];
  const two = [10, 0, 10, 90, 60, 90, 60, 200, 390, 200, 390, 300];
  separateLanes([one, two]);
  // The second one moved a lane away; its neighbours follow it.
  expect(one[7]).toBe(200);
  expect(two[7]).toBe(200 + LANE_SPACING_PX);
  expect(two[9]).toBe(two[7]!);

  // With room only above 200 (a card below), it moves up; with no room, not at all.
  const up = [10, 0, 10, 90, 60, 90, 60, 200, 390, 200, 390, 300];
  separateLanes([one.slice(), up], LANE_SPACING_PX, (route, piece) =>
    route === 1 && piece === 3 ? [120, 200 + LANE_SPACING_PX - 1] : undefined,
  );
  expect(up[7]).toBe(200 - LANE_SPACING_PX);
  const fixed = [10, 0, 10, 90, 60, 90, 60, 200, 390, 200, 390, 300];
  separateLanes([one.slice(), fixed], LANE_SPACING_PX, (route) => (route === 1 ? null : undefined));
  expect(fixed[7]).toBe(200);
});
