/**
 * A route for an arrow that goes around the cards in its way.
 *
 * The plain route (`routeOrthogonal`) has a fixed shape: out of one card, one middle piece,
 * into the other card. It cannot avoid a card that stands on its first or last piece. This
 * module finds a route through the free space between the cards, with as many corners as
 * that needs. It is used only for an arrow whose plain route passes behind a card.
 *
 * How it works. Every card is made larger by a margin (the clearance). The borders of these
 * larger boxes, drawn across the whole area, form a grid of lines; a route runs along grid
 * lines only, so it never comes closer to a card than the clearance. On this grid the
 * cheapest path is searched (the A* search): every pixel of length costs 1, every corner
 * costs `bendCost`, and a pixel inside a larger box costs many times more. A path through a
 * card is therefore taken only when no free path exists, and then it is the one with the
 * shortest hidden part. Afterwards, a piece that runs between two cards is moved to the
 * middle of the gap between them.
 *
 * The search is deterministic: the same cards give the same route.
 */
import type { Side } from "./route";

/** A rectangle as left, top, width, height. */
type Box = readonly [number, number, number, number];

/** The sides and positions of the two ends of a route, when they are fixed. */
export interface RouteEnds {
  fromSide: Side;
  /** Position of the start along its side: y for a left or right side, x for top or bottom. */
  fromAt: number;
  toSide: Side;
  toAt: number;
}

/** The numbers that shape a route around cards. */
export interface DetourSettings {
  /** Space kept between the route and a card, in pixels. Less where cards stand closer. */
  clearance: number;
  /** How many pixels of extra length one corner is worth. */
  bendCost: number;
}

/** A route around cards. */
export interface Detour {
  /** The corner points, x and y in turn, from the border of card A to the border of card B. */
  points: number[];
  fromSide: Side;
  toSide: Side;
}

/** The search looks at this many cards in the way at most: one bit each in a 32-bit mask. */
export const MAX_DETOUR_OBSTACLES = 30;
/** A pixel of route inside a card's margin costs as much as this many free pixels. */
const CROSS_FACTOR = 40;
/** The search gives up after looking at this many places. */
const MAX_EXPANSIONS = 8000;
/** The clearance is never smaller than this, however close the cards stand. */
const MIN_CLEARANCE_PX = 3;
/** Share of the smallest gap between two cards that the clearance may take. */
const GAP_SHARE = 0.4;
/** Grid lines closer than this are one line. */
const SAME_LINE_PX = 0.5;
const SIDES: readonly Side[] = ["right", "left", "bottom", "top"];

/** The smallest free distance between any two of the boxes, or infinity when none is apart. */
function smallestGap(boxes: readonly Box[]): number {
  let smallest = Number.POSITIVE_INFINITY;
  for (let i = 0; i < boxes.length; i++) {
    const [l1, t1, w1, h1] = boxes[i]!;
    for (let j = i + 1; j < boxes.length; j++) {
      const [l2, t2, w2, h2] = boxes[j]!;
      const gapX = Math.max(l2 - (l1 + w1), l1 - (l2 + w2));
      const gapY = Math.max(t2 - (t1 + h1), t1 - (t2 + h2));
      const gap = Math.max(gapX, gapY);
      if (gap > 0 && gap < smallest) smallest = gap;
    }
  }
  return smallest;
}

/** Sorted values without repeats; values closer than `SAME_LINE_PX` count as one. */
function lines(values: number[]): number[] {
  values.sort((a, b) => a - b);
  const result: number[] = [];
  for (const value of values) {
    if (result.length === 0 || value - result[result.length - 1]! > SAME_LINE_PX) {
      result.push(value);
    }
  }
  return result;
}

/** The position of the line nearest to `value` in a sorted list. */
function lineAt(sorted: readonly number[], value: number): number {
  let low = 0;
  let high = sorted.length - 1;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (sorted[middle]! < value) low = middle + 1;
    else high = middle;
  }
  if (low > 0 && value - sorted[low - 1]! < sorted[low]! - value) return low - 1;
  return low;
}

/** One possible end of a route: a side of a card and a position along it. */
interface End {
  side: Side;
  /** The point on the border of the card. */
  x: number;
  y: number;
  /** The point one clearance outside the border, where the route joins the grid. */
  gridX: number;
  gridY: number;
  /** 0 when the end piece is horizontal, 1 when it is vertical. */
  direction: 0 | 1;
}

/** The end on one side of a card. `at` is the position along the side; default: its middle. */
function endOn(box: Box, side: Side, clearance: number, at?: number): End {
  const [left, top, width, height] = box;
  if (side === "left" || side === "right") {
    const y = at ?? top + height / 2;
    const x = side === "left" ? left : left + width;
    const gridX = side === "left" ? left - clearance : left + width + clearance;
    return { side, x, y, gridX, gridY: y, direction: 0 };
  }
  const x = at ?? left + width / 2;
  const y = side === "top" ? top : top + height;
  const gridY = side === "top" ? top - clearance : top + height + clearance;
  return { side, x, y, gridX: x, gridY, direction: 1 };
}

/** A small heap of numbered entries, smallest key first; ties in the order they were added. */
class Queue {
  readonly #keys: number[] = [];
  readonly #order: number[] = [];
  readonly #values: number[] = [];
  #added = 0;

  get size(): number {
    return this.#keys.length;
  }

  #before(i: number, j: number): boolean {
    return (
      this.#keys[i]! < this.#keys[j]! ||
      (this.#keys[i] === this.#keys[j] && this.#order[i]! < this.#order[j]!)
    );
  }

  #swap(i: number, j: number): void {
    const key = this.#keys[i]!;
    this.#keys[i] = this.#keys[j]!;
    this.#keys[j] = key;
    const order = this.#order[i]!;
    this.#order[i] = this.#order[j]!;
    this.#order[j] = order;
    const value = this.#values[i]!;
    this.#values[i] = this.#values[j]!;
    this.#values[j] = value;
  }

  push(key: number, value: number): void {
    let at = this.#keys.length;
    this.#keys.push(key);
    this.#order.push(this.#added++);
    this.#values.push(value);
    while (at > 0) {
      const parent = (at - 1) >> 1;
      if (!this.#before(at, parent)) break;
      this.#swap(at, parent);
      at = parent;
    }
  }

  /** Removes and returns the value with the smallest key. Call only when `size` is not 0. */
  pop(): number {
    const top = this.#values[0]!;
    const last = this.#keys.length - 1;
    this.#swap(0, last);
    this.#keys.pop();
    this.#order.pop();
    this.#values.pop();
    let at = 0;
    for (;;) {
      const left = at * 2 + 1;
      const right = left + 1;
      let smallest = at;
      if (left < last && this.#before(left, smallest)) smallest = left;
      if (right < last && this.#before(right, smallest)) smallest = right;
      if (smallest === at) break;
      this.#swap(at, smallest);
      at = smallest;
    }
    return top;
  }
}

/**
 * The room a piece of a route has to move sideways: between the nearest cards on its two
 * sides, over the length of the piece. A side without a card gives infinity.
 *
 * @param points The corner points of the route.
 * @param piece The piece from point `piece` to point `piece + 1`.
 * @returns The lowest and highest position the piece can have, or null when a card lies
 *   across the piece (the piece passes behind it).
 */
export function roomOfPiece(
  points: readonly number[],
  piece: number,
  boxes: ArrayLike<number>,
  count: number,
): [low: number, high: number] | null {
  const x0 = points[piece * 2]!;
  const y0 = points[piece * 2 + 1]!;
  const x1 = points[piece * 2 + 2]!;
  const y1 = points[piece * 2 + 3]!;
  const vertical = Math.abs(x0 - x1) < Math.abs(y0 - y1);
  const position = vertical ? x0 : y0;
  const spanLow = vertical ? Math.min(y0, y1) : Math.min(x0, x1);
  const spanHigh = vertical ? Math.max(y0, y1) : Math.max(x0, x1);
  let low = Number.NEGATIVE_INFINITY;
  let high = Number.POSITIVE_INFINITY;
  for (let i = 0; i < count; i++) {
    const left = boxes[i * 4]!;
    const top = boxes[i * 4 + 1]!;
    const right = left + boxes[i * 4 + 2]!;
    const bottom = top + boxes[i * 4 + 3]!;
    // Only cards beside the piece matter: those that share a part of its length.
    const alongLow = vertical ? top : left;
    const alongHigh = vertical ? bottom : right;
    if (alongHigh <= spanLow || alongLow >= spanHigh) continue;
    const acrossLow = vertical ? left : top;
    const acrossHigh = vertical ? right : bottom;
    if (acrossHigh <= position + SAME_LINE_PX) low = Math.max(low, acrossHigh);
    else if (acrossLow >= position - SAME_LINE_PX) high = Math.min(high, acrossLow);
    else return null;
  }
  return [low, high];
}

/**
 * Moves each inner piece of a route that runs between two cards to the middle of the gap
 * between them. A piece with a card on one side only stays where it is. The first and the
 * last piece are fixed by the ends of the route and never move.
 */
function centreInGaps(points: number[], boxes: ArrayLike<number>, count: number): void {
  const pieces = points.length / 2 - 1;
  for (let piece = 1; piece < pieces - 1; piece++) {
    const room = roomOfPiece(points, piece, boxes, count);
    if (!room || !Number.isFinite(room[0]) || !Number.isFinite(room[1])) continue;
    const vertical =
      Math.abs(points[piece * 2]! - points[piece * 2 + 2]!) <
      Math.abs(points[piece * 2 + 1]! - points[piece * 2 + 3]!);
    const axis = vertical ? 0 : 1;
    const position = points[piece * 2 + axis]!;
    const target = (room[0] + room[1]) / 2;
    // The pieces before and after must keep their direction: the piece may not move past
    // the far end of either of them.
    const before = points[(piece - 1) * 2 + axis]!;
    const after = points[(piece + 2) * 2 + axis]!;
    if ((target - before) * (position - before) <= 0) continue;
    if ((target - after) * (position - after) <= 0) continue;
    points[piece * 2 + axis] = target;
    points[(piece + 1) * 2 + axis] = target;
  }
}

/**
 * Finds a route from card A to card B that goes around the other cards.
 *
 * @param obstacles The cards in the way, four numbers each (left, top, width, height). At
 *   most `MAX_DETOUR_OBSTACLES` are used.
 * @param count How many rectangles of `obstacles` to use.
 * @param ends When given, the route uses these sides and positions. Without them, it uses
 *   the middle of whichever sides give the cheapest route.
 * @returns The route, or null when the search was too large to finish.
 */
export function routeAround(
  a: Box,
  b: Box,
  obstacles: ArrayLike<number>,
  count: number,
  settings: DetourSettings,
  ends?: RouteEnds,
): Detour | null {
  const used = Math.min(count, MAX_DETOUR_OBSTACLES);
  const boxes: Box[] = [a, b];
  for (let i = 0; i < used; i++) {
    boxes.push([
      obstacles[i * 4]!,
      obstacles[i * 4 + 1]!,
      obstacles[i * 4 + 2]!,
      obstacles[i * 4 + 3]!,
    ]);
  }
  // Where cards stand close together, a smaller clearance keeps the gap between them open.
  const clearance = Math.max(
    MIN_CLEARANCE_PX,
    Math.min(settings.clearance, smallestGap(boxes) * GAP_SHARE),
  );

  const starts = ends
    ? [endOn(a, ends.fromSide, clearance, ends.fromAt)]
    : SIDES.map((side) => endOn(a, side, clearance));
  const targets = ends
    ? [endOn(b, ends.toSide, clearance, ends.toAt)]
    : SIDES.map((side) => endOn(b, side, clearance));

  // The grid: the borders of every card with its margin, and the lines of the ends.
  const xValues: number[] = [];
  const yValues: number[] = [];
  for (const [left, top, width, height] of boxes) {
    xValues.push(left - clearance, left + width + clearance);
    yValues.push(top - clearance, top + height + clearance);
  }
  for (const end of [...starts, ...targets]) {
    xValues.push(end.gridX);
    yValues.push(end.gridY);
  }
  const xs = lines(xValues);
  const ys = lines(yValues);
  const nx = xs.length;
  const ny = ys.length;

  // For every cell of the grid, the cards (with margin) that cover it: one bit per card.
  const cellsWide = nx - 1;
  const covered = new Int32Array(Math.max(0, cellsWide * (ny - 1)));
  boxes.forEach(([left, top, width, height], k) => {
    const i0 = lineAt(xs, left - clearance);
    const i1 = lineAt(xs, left + width + clearance);
    const j0 = lineAt(ys, top - clearance);
    const j1 = lineAt(ys, top + height + clearance);
    for (let j = j0; j < j1; j++) {
      for (let i = i0; i < i1; i++) {
        covered[i + j * cellsWide] = covered[i + j * cellsWide]! | (1 << k);
      }
    }
  });
  const cell = (i: number, j: number) =>
    i < 0 || j < 0 || i >= cellsWide || j >= ny - 1 ? 0 : covered[i + j * cellsWide]!;
  /** True when the grid edge from (i, j) to its right neighbour runs inside a card's margin. */
  const blockedRight = (i: number, j: number) => (cell(i, j - 1) & cell(i, j)) !== 0;
  /** The same for the edge from (i, j) to the neighbour below. */
  const blockedDown = (i: number, j: number) => (cell(i - 1, j) & cell(i, j)) !== 0;

  // A place of the search is a grid point together with the direction of arrival, because
  // a corner costs extra. Its number is (point * 2 + direction).
  const places = nx * ny * 2;
  const goal = places; // one more place: "arrived at card B"
  const cost = new Float64Array(places + 1).fill(Number.POSITIVE_INFINITY);
  const cameFrom = new Int32Array(places + 1).fill(-1);
  const finished = new Uint8Array(places + 1);
  const startOf = new Int8Array(places).fill(-1);
  const targetAt = new Map<number, number>();
  const targetPoints = targets.map((end, t) => {
    const i = lineAt(xs, end.gridX);
    const j = lineAt(ys, end.gridY);
    targetAt.set(i + j * nx, t);
    return [xs[i]!, ys[j]!] as const;
  });
  /** The least a route from this point to card B can still cost. */
  const remaining = (i: number, j: number) => {
    let least = Number.POSITIVE_INFINITY;
    for (const [x, y] of targetPoints) {
      least = Math.min(least, Math.abs(xs[i]! - x) + Math.abs(ys[j]! - y));
    }
    return least + clearance;
  };

  const queue = new Queue();
  starts.forEach((end, s) => {
    const i = lineAt(xs, end.gridX);
    const j = lineAt(ys, end.gridY);
    const place = (i + j * nx) * 2 + end.direction;
    // The piece from the border of card A to the grid is already walked.
    if (clearance < cost[place]!) {
      cost[place] = clearance;
      startOf[place] = s;
      queue.push(clearance + remaining(i, j), place);
    }
  });

  let expansions = 0;
  let found = false;
  while (queue.size > 0) {
    const place = queue.pop();
    if (finished[place]) continue;
    finished[place] = 1;
    if (place === goal) {
      found = true;
      break;
    }
    if (++expansions > MAX_EXPANSIONS) return null;
    const point = place >> 1;
    const direction = place & 1;
    const i = point % nx;
    const j = (point - i) / nx;
    const soFar = cost[place]!;

    // Arriving: the last piece goes straight into card B; turning into it is one corner.
    const target = targetAt.get(point);
    if (target !== undefined) {
      const turn = targets[target]!.direction === direction ? 0 : settings.bendCost;
      const total = soFar + clearance + turn;
      if (total < cost[goal]!) {
        cost[goal] = total;
        cameFrom[goal] = place;
        queue.push(total, goal);
      }
    }

    // The four neighbours on the grid.
    for (let move = 0; move < 4; move++) {
      const di = move === 0 ? 1 : move === 1 ? -1 : 0;
      const dj = move === 2 ? 1 : move === 3 ? -1 : 0;
      const ni = i + di;
      const nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= nx || nj >= ny) continue;
      const nextDirection = dj === 0 ? 0 : 1;
      const next = (ni + nj * nx) * 2 + nextDirection;
      if (finished[next]) continue;
      const length = dj === 0 ? Math.abs(xs[ni]! - xs[i]!) : Math.abs(ys[nj]! - ys[j]!);
      const blocked = dj === 0 ? blockedRight(Math.min(i, ni), j) : blockedDown(i, Math.min(j, nj));
      const total =
        soFar +
        length * (blocked ? CROSS_FACTOR : 1) +
        (nextDirection === direction ? 0 : settings.bendCost);
      if (total < cost[next]!) {
        cost[next] = total;
        cameFrom[next] = place;
        queue.push(total + remaining(ni, nj), next);
      }
    }
  }
  if (!found) return null;

  // Walk back from card B to card A.
  const reversed: number[] = [];
  let place = cameFrom[goal]!;
  const target = targets[targetAt.get(place >> 1)!]!;
  let start = starts[0]!;
  for (;;) {
    const point = place >> 1;
    const i = point % nx;
    reversed.push(ys[(point - i) / nx]!, xs[i]!);
    const before = cameFrom[place]!;
    if (before < 0) {
      start = starts[startOf[place]!]!;
      break;
    }
    place = before;
  }
  const path = [start.x, start.y, ...reversed.reverse(), target.x, target.y];

  // Keep only the corners: drop a point that lies on the line between its neighbours.
  const points: number[] = [path[0]!, path[1]!];
  for (let p = 2; p < path.length - 2; p += 2) {
    const px = points[points.length - 2]!;
    const py = points[points.length - 1]!;
    const x = path[p]!;
    const y = path[p + 1]!;
    const nextX = path[p + 2]!;
    const nextY = path[p + 3]!;
    const same = Math.abs(x - px) < SAME_LINE_PX && Math.abs(y - py) < SAME_LINE_PX;
    const straight =
      (Math.abs(px - x) < SAME_LINE_PX && Math.abs(x - nextX) < SAME_LINE_PX) ||
      (Math.abs(py - y) < SAME_LINE_PX && Math.abs(y - nextY) < SAME_LINE_PX);
    if (!same && !straight) points.push(x, y);
  }
  points.push(path[path.length - 2]!, path[path.length - 1]!);

  const flat = new Float64Array(boxes.length * 4);
  boxes.forEach((box, k) => {
    flat.set(box, k * 4);
  });
  centreInGaps(points, flat, boxes.length);
  return { points, fromSide: start.side, toSide: target.side };
}
