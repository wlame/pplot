import { expect, test } from "bun:test";
import { partsInside } from "../../src/core/route";
import { type Detour, roomOfPiece, routeAround } from "../../src/core/route-grid";

type Box = [number, number, number, number];
const SETTINGS = { clearance: 12, bendCost: 40 };

/** Five cards in two rows: the case of a route whose plain form passes behind a card. */
const customer: Box = [40, 90, 130, 70];
const courier: Box = [220, 90, 130, 70];
const system: Box = [440, 70, 200, 110];
const payment: Box = [40, 270, 130, 70];
const production: Box = [210, 250, 200, 110];

const flat = (boxes: Box[]) => boxes.flat();
/** True when every piece of the route is horizontal or vertical. */
function rightAngled(points: readonly number[]): boolean {
  for (let i = 2; i < points.length; i += 2) {
    if (points[i] !== points[i - 2] && points[i + 1] !== points[i - 1]) return false;
  }
  return true;
}
/** True when the point lies on the border of the box. */
function onBorder(x: number, y: number, [left, top, width, height]: Box): boolean {
  const insideX = x >= left && x <= left + width;
  const insideY = y >= top && y <= top + height;
  return (
    ((x === left || x === left + width) && insideY) ||
    ((y === top || y === top + height) && insideX)
  );
}
const first = (route: Detour) => [route.points[0]!, route.points[1]!] as const;
const last = (route: Detour) =>
  [route.points[route.points.length - 2]!, route.points[route.points.length - 1]!] as const;

test("a route goes through the free space between the cards, behind none of them", () => {
  const others = [customer, courier, production];
  const route = routeAround(system, payment, flat(others), others.length, SETTINGS)!;
  expect(rightAngled(route.points)).toBe(true);
  expect(onBorder(...first(route), system)).toBe(true);
  expect(onBorder(...last(route), payment)).toBe(true);
  expect(partsInside(route.points, flat(others), others.length)).toEqual([]);
  // It keeps the clearance: no part of it lies inside a card made 6 pixels larger.
  const larger = others.map(([l, t, w, h]): Box => [l - 6, t - 6, w + 12, h + 12]);
  expect(partsInside(route.points, flat(larger), larger.length)).toEqual([]);
  // The free way enters the payment card from above, through the row between the cards.
  expect(route.toSide).toBe("top");
});

test("a piece that runs between two cards is in the middle of the gap", () => {
  const others = [customer, courier, production];
  const route = routeAround(system, payment, flat(others), others.length, SETTINGS)!;
  // The long horizontal piece: between the upper row (down to 180) and the lower (from 250).
  const points = route.points;
  let longest = 0;
  let y = Number.NaN;
  for (let i = 2; i < points.length; i += 2) {
    const length = Math.abs(points[i]! - points[i - 2]!);
    if (points[i + 1] === points[i - 1] && length > longest) {
      longest = length;
      y = points[i + 1]!;
    }
  }
  // Above it the lowest card of the upper row that it passes, below it the production card.
  expect(y).toBeGreaterThan(180);
  expect(y).toBeLessThan(250);
  expect(y).toBe((160 + 250) / 2);
});

test("two cards with nothing between them get the short direct route", () => {
  const route = routeAround([0, 0, 100, 60], [300, 0, 100, 60], [], 0, SETTINGS)!;
  expect(route.points).toEqual([100, 30, 300, 30]);
  expect([route.fromSide, route.toSide]).toEqual(["right", "left"]);
});

test("fixed ends are used as given", () => {
  const others = [customer, courier, production];
  const route = routeAround(system, payment, flat(others), others.length, SETTINGS, {
    fromSide: "bottom",
    fromAt: 500,
    toSide: "right",
    toAt: 300,
  })!;
  expect(first(route)).toEqual([500, 180]);
  expect(last(route)).toEqual([170, 300]);
  expect([route.fromSide, route.toSide]).toEqual(["bottom", "right"]);
  expect(rightAngled(route.points)).toBe(true);
  expect(partsInside(route.points, flat(others), others.length)).toEqual([]);
});

test("without a free way the route passes behind the card where that is shortest", () => {
  // A wall far too long to walk around.
  const wall: Box = [190, -20000, 20, 40000];
  const route = routeAround([0, 0, 100, 60], [300, 0, 100, 60], flat([wall]), 1, SETTINGS)!;
  expect(rightAngled(route.points)).toBe(true);
  const hidden = partsInside(route.points, flat([wall]), 1);
  // One part, straight across the 20 pixels of the wall.
  expect(hidden).toHaveLength(4);
  expect(Math.abs(hidden[2]! - hidden[0]!)).toBe(20);
});

test("cards that stand close together still have a way between them", () => {
  // The gap between the two obstacles is 10 pixels: less than twice the clearance.
  const upper: Box = [150, -300, 100, 325];
  const lower: Box = [150, 35, 100, 300];
  const others = [upper, lower];
  const route = routeAround([0, 0, 100, 60], [300, 0, 100, 60], flat(others), 2, SETTINGS)!;
  expect(partsInside(route.points, flat(others), 2)).toEqual([]);
  // The way through the gap, not the long way around.
  expect(route.points.every((value, i) => i % 2 === 0 || (value > -50 && value < 100))).toBe(true);
});

test("the same cards give the same route", () => {
  const others = [customer, courier, production];
  const one = routeAround(system, payment, flat(others), others.length, SETTINGS);
  const two = routeAround(system, payment, flat(others), others.length, SETTINGS);
  expect(one).toEqual(two);
});

test("the room of a piece is the gap between the nearest cards beside it", () => {
  const boxes = flat([
    [0, 0, 100, 400],
    [300, 100, 50, 50],
    [500, 500, 50, 50],
  ]);
  // A vertical piece at x = 200 from y = 0 to y = 300: a card on each side.
  expect(roomOfPiece([200, 0, 200, 300], 0, boxes, 3)).toEqual([100, 300]);
  // Lower down, only the card on the left is beside it.
  expect(roomOfPiece([200, 200, 200, 300], 0, boxes, 3)).toEqual([100, Number.POSITIVE_INFINITY]);
  // A horizontal piece through the first card has no room: it passes behind the card.
  expect(roomOfPiece([-50, 200, 200, 200], 0, boxes, 3)).toBeNull();
});
