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
