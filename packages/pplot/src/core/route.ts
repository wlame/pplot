/**
 * Arrow routing: small geometry helpers that keep arrows readable.
 *
 * An arrow is one curve from a start point to an end point, shaped by one control point.
 * Routing means choosing that control point so the curve passes beside a card that lies in
 * its way, and finding where an arrow to something off screen leaves the view.
 */

/** Space kept between a routed arrow and the card it goes around, in pixels. */
const CLEARANCE_PX = 10;
/** A curve never bows further from the straight line than this share of its length. */
const MAX_BOW_FRACTION = 0.6;
/** Near its ends a curve has little freedom; an obstacle is treated as at least this far in. */
const MIN_REACH = 0.25;

/**
 * Chooses the control point of the curve from (x0, y0) to (x1, y1).
 *
 * Without obstacles the curve bows a little to one side (`defaultBow` times its length), so
 * that an arrow and its opposite do not lie on each other. When the straight line would
 * cross one of the obstacle rectangles, the curve bows as far as needed to pass the worst
 * one, on the side where less bending is needed.
 *
 * @param obstacles Rectangles as left, top, width, height, four numbers each.
 * @param count How many rectangles of `obstacles` to use.
 */
export function routeControl(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  obstacles: ArrayLike<number>,
  count: number,
  defaultBow: number,
): [cx: number, cy: number] {
  const length = Math.hypot(x1 - x0, y1 - y0);
  const midX = (x0 + x1) / 2;
  const midY = (y0 + y1) / 2;
  if (!(length > 0)) return [midX, midY];
  // Unit vectors along the line and across it.
  const ux = (x1 - x0) / length;
  const uy = (y1 - y0) / length;
  const nx = -uy;
  const ny = ux;

  let bow = defaultBow * length;
  let worst = 0;
  for (let i = 0; i < count; i++) {
    const left = obstacles[i * 4]!;
    const top = obstacles[i * 4 + 1]!;
    const width = obstacles[i * 4 + 2]!;
    const height = obstacles[i * 4 + 3]!;
    const cx = left + width / 2;
    const cy = top + height / 2;
    // Position of the rectangle's centre along the line (0 at the start, 1 at the end) and
    // its signed distance from the line.
    const along = ((cx - x0) * ux + (cy - y0) * uy) / length;
    const across = (cx - x0) * nx + (cy - y0) * ny;
    // Half of the rectangle's size, measured along and across the line.
    const halfAlong = (Math.abs(ux) * width + Math.abs(uy) * height) / 2 / length;
    const halfAcross = (Math.abs(nx) * width + Math.abs(ny) * height) / 2;
    if (along + halfAlong <= 0 || along - halfAlong >= 1) continue; // beside the line's ends
    const overlap = halfAcross + CLEARANCE_PX - Math.abs(across);
    if (overlap <= 0 || overlap <= worst) continue; // the line already passes clear of it
    worst = overlap;
    // Pass on the side away from the rectangle's centre: less bending is needed there.
    const side = across >= 0 ? -1 : 1;
    const needed = across + side * (halfAcross + CLEARANCE_PX);
    // The curve reaches 3·t·(1−t) of the control offset at position t along the line.
    const t = Math.min(1 - MIN_REACH, Math.max(MIN_REACH, along));
    bow = needed / (3 * t * (1 - t));
  }
  const limit = MAX_BOW_FRACTION * length;
  bow = Math.max(-limit, Math.min(limit, bow));
  return [midX + nx * bow, midY + ny * bow];
}

/**
 * The point where the straight line from an inside point towards an outside point leaves a
 * view that is `inset` pixels smaller on every side. Used to place the label of an arrow
 * whose other end is off screen. Returns null when the first point is not inside.
 */
export function exitPoint(
  insideX: number,
  insideY: number,
  outsideX: number,
  outsideY: number,
  viewWidth: number,
  viewHeight: number,
  inset: number,
): [x: number, y: number] | null {
  const minX = inset;
  const minY = inset;
  const maxX = viewWidth - inset;
  const maxY = viewHeight - inset;
  if (insideX < minX || insideX > maxX || insideY < minY || insideY > maxY) return null;
  const dx = outsideX - insideX;
  const dy = outsideY - insideY;
  let t = 1;
  if (dx > 0) t = Math.min(t, (maxX - insideX) / dx);
  if (dx < 0) t = Math.min(t, (minX - insideX) / dx);
  if (dy > 0) t = Math.min(t, (maxY - insideY) / dy);
  if (dy < 0) t = Math.min(t, (minY - insideY) / dy);
  return [insideX + dx * t, insideY + dy * t];
}

/** A right-angle route needs at least this much free space between the two cards. */
const MIN_ROUTE_GAP_PX = 14;
/** How far an arrow's end moves along a card's side towards the other card (0 = always the middle). */
const PORT_SPREAD = 0.3;
/** Positions that the middle piece of a route tries, as shares of the way between the cards. */
const MIDDLE_POSITIONS = [0.5, 0.3, 0.7, 0.15, 0.85] as const;

function clampTo(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

/** True when the straight piece from (x0, y0) to (x1, y1), horizontal or vertical, crosses the rectangle. */
function pieceCrosses(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  left: number,
  top: number,
  width: number,
  height: number,
): boolean {
  return (
    Math.min(x0, x1) < left + width &&
    Math.max(x0, x1) > left &&
    Math.min(y0, y1) < top + height &&
    Math.max(y0, y1) > top
  );
}

/**
 * A right-angle route from card A to card B: horizontal and vertical pieces only.
 *
 * The route leaves A on the side that faces B and enters B on the side that faces A. Each
 * end sits a little towards the other card instead of in the middle of the side, so that
 * arrows to different cards use different points. With cards beside each other the route is
 * "across, along, across"; when the two sides overlap enough it is one straight piece. The
 * middle piece is moved when it would run through another card.
 *
 * @param a,b The two cards as left, top, width, height.
 * @param obstacles Other cards, four numbers each. `count` says how many to use.
 * @param lane A sideways shift in pixels, so that A→B and B→A do not lie on each other.
 * @param ports Fixed positions of the two ends along their sides (x for a top or bottom
 *   side, y for a left or right side). When given, they replace the automatic positions.
 * @returns The corner points as x, y pairs, or null when the cards overlap or nearly touch.
 */
export function routeOrthogonal(
  a: readonly [number, number, number, number],
  b: readonly [number, number, number, number],
  obstacles: ArrayLike<number>,
  count: number,
  lane = 0,
  ports?: { from: number; to: number },
): number[] | null {
  const [al, at, aw, ah] = a;
  const [bl, bt, bw, bh] = b;
  const gapRight = bl - (al + aw); // B lies to the right of A by this much
  const gapLeft = al - (bl + bw);
  const gapDown = bt - (at + ah);
  const gapUp = at - (bt + bh);
  const gapX = Math.max(gapRight, gapLeft);
  const gapY = Math.max(gapDown, gapUp);
  const horizontal = gapX >= MIN_ROUTE_GAP_PX && (gapX >= gapY || gapY < MIN_ROUTE_GAP_PX);
  if (!horizontal && gapY < MIN_ROUTE_GAP_PX) return null;

  // Work in "main" and "cross" directions, so one piece of code serves both orientations.
  // For a horizontal route main is x; for a vertical one main is y.
  const aMain = horizontal ? al : at;
  const aMainSize = horizontal ? aw : ah;
  const aCross = horizontal ? at : al;
  const aCrossSize = horizontal ? ah : aw;
  const bMain = horizontal ? bl : bt;
  const bMainSize = horizontal ? bw : bh;
  const bCross = horizontal ? bt : bl;
  const bCrossSize = horizontal ? bh : bw;
  const forward = horizontal ? gapRight >= gapLeft : gapDown >= gapUp;
  const start = forward ? aMain + aMainSize : aMain;
  const end = forward ? bMain : bMain + bMainSize;

  // The points where the route leaves A and enters B, measured across the main direction.
  const aCentre = aCross + aCrossSize / 2;
  const bCentre = bCross + bCrossSize / 2;
  const marginA = Math.min(10, aCrossSize * 0.2);
  const marginB = Math.min(10, bCrossSize * 0.2);
  const lowA = aCross + marginA;
  const highA = aCross + aCrossSize - marginA;
  const lowB = bCross + marginB;
  const highB = bCross + bCrossSize - marginB;
  let from = ports
    ? clampTo(ports.from, lowA, highA)
    : clampTo(aCentre + (bCentre - aCentre) * PORT_SPREAD + lane, lowA, highA);
  let to = ports
    ? clampTo(ports.to, lowB, highB)
    : clampTo(bCentre + (aCentre - bCentre) * PORT_SPREAD + lane, lowB, highB);

  const point = (main: number, cross: number): [number, number] =>
    horizontal ? [main, cross] : [cross, main];

  // When the two sides face each other over a shared stretch, one straight piece is enough.
  const sharedLow = Math.max(lowA, lowB);
  const sharedHigh = Math.min(highA, highB);
  if (sharedLow <= sharedHigh) {
    if (ports) {
      // With fixed ends, stay straight only when one of them fits both cards. The end on A
      // is preferred, so that arrows leaving one card stay apart.
      const common = from >= lowB && from <= highB ? from : to >= lowA && to <= highA ? to : null;
      if (common !== null) return [...point(start, common), ...point(end, common)];
    } else {
      from = clampTo((from + to) / 2, sharedLow, sharedHigh);
      to = from;
      return [...point(start, from), ...point(end, to)];
    }
  }

  // Three pieces. Try a few positions for the middle one and keep the one that crosses the
  // fewest cards; on a tie the earlier position (nearer the middle) wins.
  let best: number[] = [];
  let bestCrossings = Number.POSITIVE_INFINITY;
  for (const share of MIDDLE_POSITIONS) {
    const middle = start + (end - start) * share;
    const points = [
      ...point(start, from),
      ...point(middle, from),
      ...point(middle, to),
      ...point(end, to),
    ];
    let crossings = 0;
    for (let i = 0; i < count; i++) {
      for (let p = 0; p < 3; p++) {
        if (
          pieceCrosses(
            points[p * 2]!,
            points[p * 2 + 1]!,
            points[p * 2 + 2]!,
            points[p * 2 + 3]!,
            obstacles[i * 4]!,
            obstacles[i * 4 + 1]!,
            obstacles[i * 4 + 2]!,
            obstacles[i * 4 + 3]!,
          )
        ) {
          crossings++;
          break;
        }
      }
    }
    if (crossings < bestCrossings) {
      best = points;
      bestCrossings = crossings;
      if (crossings === 0) break;
    }
  }
  return best;
}

/**
 * The parts of a line that lie inside one of the given rectangles: the parts of an arrow
 * that a card covers. Each straight piece of the line is clipped against each rectangle
 * (Liang-Barsky), so the line may have any direction.
 *
 * @param points The corner points of the line, x and y in turn.
 * @param rects Rectangles as left, top, width, height, four numbers each.
 * @param count How many rectangles of `rects` to use.
 * @param minLength A part shorter than this is left out: a line that only clips a corner.
 * @returns The parts, four numbers each: x0, y0, x1, y1.
 */
export function partsInside(
  points: readonly number[],
  rects: ArrayLike<number>,
  count: number,
  minLength = 4,
): number[] {
  const parts: number[] = [];
  for (let p = 0; p + 3 < points.length; p += 2) {
    const x0 = points[p]!;
    const y0 = points[p + 1]!;
    const dx = points[p + 2]! - x0;
    const dy = points[p + 3]! - y0;
    for (let i = 0; i < count; i++) {
      const left = rects[i * 4]!;
      const top = rects[i * 4 + 1]!;
      const right = left + rects[i * 4 + 2]!;
      const bottom = top + rects[i * 4 + 3]!;
      // The piece is x0 + t * dx, y0 + t * dy for t from 0 to 1. Each border of the
      // rectangle narrows the range of t that is inside.
      let enter = 0;
      let leave = 1;
      let outside = false;
      for (const [p1, q] of [
        [-dx, x0 - left],
        [dx, right - x0],
        [-dy, y0 - top],
        [dy, bottom - y0],
      ] as const) {
        if (p1 === 0) {
          // Parallel to this border: on or beyond it means no part is inside.
          if (q <= 0) outside = true;
        } else if (p1 < 0) {
          enter = Math.max(enter, q / p1);
        } else {
          leave = Math.min(leave, q / p1);
        }
      }
      if (outside || enter >= leave) continue;
      if ((leave - enter) * Math.hypot(dx, dy) < minLength) continue;
      parts.push(x0 + enter * dx, y0 + enter * dy, x0 + leave * dx, y0 + leave * dy);
    }
  }
  return parts;
}

/** Total length of a line through the given points (x, y pairs). */
export function polylineLength(points: readonly number[]): number {
  let length = 0;
  for (let i = 2; i < points.length; i += 2) {
    length += Math.hypot(points[i]! - points[i - 2]!, points[i + 1]! - points[i - 1]!);
  }
  return length;
}

/** The point at share `t` (0 = start, 1 = end) of the way along a line through the given points. */
export function pointAlong(points: readonly number[], t: number): [number, number] {
  const target = polylineLength(points) * clampTo(t, 0, 1);
  let walked = 0;
  for (let i = 2; i < points.length; i += 2) {
    const dx = points[i]! - points[i - 2]!;
    const dy = points[i + 1]! - points[i - 1]!;
    const piece = Math.hypot(dx, dy);
    if (walked + piece >= target && piece > 0) {
      const share = (target - walked) / piece;
      return [points[i - 2]! + dx * share, points[i - 1]! + dy * share];
    }
    walked += piece;
  }
  return [points[points.length - 2] ?? 0, points[points.length - 1] ?? 0];
}

/** The four sides of a card. */
export type Side = "right" | "left" | "bottom" | "top";

/**
 * Which side of card A a right-angle route to card B leaves from, and which side of B it
 * enters. Returns null when the cards are too close for such a route. The rule is the same
 * one `routeOrthogonal` uses, so both always agree.
 */
export function routeSides(
  a: readonly [number, number, number, number],
  b: readonly [number, number, number, number],
): { from: Side; to: Side } | null {
  const gapRight = b[0] - (a[0] + a[2]);
  const gapLeft = a[0] - (b[0] + b[2]);
  const gapDown = b[1] - (a[1] + a[3]);
  const gapUp = a[1] - (b[1] + b[3]);
  const gapX = Math.max(gapRight, gapLeft);
  const gapY = Math.max(gapDown, gapUp);
  const horizontal = gapX >= MIN_ROUTE_GAP_PX && (gapX >= gapY || gapY < MIN_ROUTE_GAP_PX);
  if (!horizontal && gapY < MIN_ROUTE_GAP_PX) return null;
  if (horizontal) {
    return gapRight >= gapLeft ? { from: "right", to: "left" } : { from: "left", to: "right" };
  }
  return gapDown >= gapUp ? { from: "bottom", to: "top" } : { from: "top", to: "bottom" };
}

/** Distance kept between two arrow ends on the same side of a card, when there is room. */
export const PORT_SPACING_PX = 9;

/**
 * Positions for `count` arrow ends along one side of a card, which starts at `start` and is
 * `size` long. The ends are spread around the middle, a fixed distance apart, and squeezed
 * evenly when the side is too short for that. Position `i` is for the i-th end in order.
 */
export function spreadPorts(
  start: number,
  size: number,
  count: number,
  portSpacing = PORT_SPACING_PX,
): number[] {
  if (count <= 0) return [];
  const margin = Math.min(10, size * 0.2);
  const room = Math.max(0, size - 2 * margin);
  const spacing = count > 1 ? Math.min(portSpacing, room / (count - 1)) : 0;
  const first = start + size / 2 - (spacing * (count - 1)) / 2;
  return Array.from({ length: count }, (_, i) => first + i * spacing);
}

/** Distance between two lanes of parallel arrow pieces. */
export const LANE_SPACING_PX = 6;

/**
 * Moves the inner pieces of routes apart, so that no two of them lie on each other. Each
 * route is given as its corner points (x, y pairs). The first and the last piece of a route
 * are fixed by its ends; every piece between them can move sideways. A plain route of three
 * pieces has one such piece, the middle one.
 *
 * Pieces are handled in a fixed order. Each one is moved, a lane at a time and alternating
 * to both sides, until it is clear of the pieces placed before it. A piece never moves past
 * the far end of the piece before or after it, so every piece of its route keeps its
 * direction.
 *
 * @param roomOf Optional: for a piece of a route (route number, piece number), the lowest
 *   and highest position it may have, for example between the cards beside it. Null means
 *   that the piece must stay where it is.
 */
export function separateLanes(
  routes: readonly (number[] | null)[],
  laneSpacing = LANE_SPACING_PX,
  roomOf?: (route: number, piece: number) => readonly [number, number] | null | undefined,
): void {
  interface Piece {
    vertical: boolean;
    low: number; // extent of the piece along its own direction
    high: number;
    position: number; // its coordinate across that direction
  }
  const placed: Piece[] = [];
  routes.forEach((route, routeNumber) => {
    if (!route || route.length < 8) return;
    const pieces = route.length / 2 - 1;
    for (let k = 1; k < pieces - 1; k++) {
      const vertical = route[k * 2] === route[k * 2 + 2];
      // The coordinate across the piece: x for a vertical piece, y for a horizontal one.
      const across = vertical ? 0 : 1;
      const along = 1 - across;
      const position = route[k * 2 + across]!;
      const a = route[k * 2 + along]!;
      const b = route[k * 2 + 2 + along]!;
      // How far it may move: not past the far ends of its two neighbours.
      let min = Number.NEGATIVE_INFINITY;
      let max = Number.POSITIVE_INFINITY;
      for (const neighbour of [route[(k - 1) * 2 + across]!, route[(k + 2) * 2 + across]!]) {
        if (neighbour < position) min = Math.max(min, neighbour + laneSpacing);
        else if (neighbour > position) max = Math.min(max, neighbour - laneSpacing);
      }
      const room = roomOf?.(routeNumber, k);
      if (room === null) {
        min = position;
        max = position;
      } else if (room) {
        min = Math.max(min, room[0] + laneSpacing);
        max = Math.min(max, room[1] - laneSpacing);
      }
      const piece: Piece = { vertical, low: Math.min(a, b), high: Math.max(a, b), position };
      const clashes = (at: number) =>
        placed.some(
          (other) =>
            other.vertical === piece.vertical &&
            Math.abs(other.position - at) < laneSpacing - 0.01 &&
            other.low < piece.high &&
            piece.low < other.high,
        );
      if (clashes(position)) {
        // Try lanes on both sides, nearest first: +1, -1, +2, -2, ...
        for (let step = 1; step <= 12; step++) {
          const up = position + step * laneSpacing;
          const down = position - step * laneSpacing;
          if (up <= max && !clashes(up)) {
            piece.position = up;
            break;
          }
          if (down >= min && !clashes(down)) {
            piece.position = down;
            break;
          }
        }
        route[k * 2 + across] = piece.position;
        route[k * 2 + 2 + across] = piece.position;
      }
      placed.push(piece);
    }
  });
}
