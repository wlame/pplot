/**
 * The ground texture: a quiet, regular pattern behind the map.
 *
 * The pattern is fixed to the map, so it moves when the reader moves the view and grows
 * when the reader zooms in. This gives a sense of motion and of scale where no card is in
 * sight. The map can be zoomed without limit, so one fixed pattern would become either too
 * dense or too sparse. The pattern therefore has levels: each level has half the spacing of
 * the one before. Two levels are shown at a time. While the reader zooms in, the finer one
 * fades in; when its spacing has doubled, it takes the place of the coarser one, and the
 * next finer level starts to fade in. The spacing on screen so always stays in one range.
 */

/** One level of the pattern, in CSS pixels. */
export interface GroundLevel {
  /** Distance between two neighbouring marks, the same in both directions. */
  spacing: number;
  /** Position of the first mark at or after the left and the top edge of the view. */
  offsetX: number;
  offsetY: number;
  /** From 0 to 1: how strongly the level is drawn. */
  strength: number;
}

/** Limits of the smallest spacing that a page may ask for, in pixels. */
export const MIN_GROUND_SIZE = 8;
export const MAX_GROUND_SIZE = 200;

/**
 * Beyond this distance from the view, the position of the map's top-left corner is no
 * longer known to a fraction of a pixel, and the pattern would shake. It is then left out.
 */
const MAX_PRECISE_DISTANCE = 1e12;

/** The remainder of `value` divided by `step`, always from 0 up to `step`. */
function positiveRemainder(value: number, step: number): number {
  return ((value % step) + step) % step;
}

/**
 * The levels of the pattern for one frame, the coarser one first.
 *
 * @param rootLeft, rootTop Where the top-left corner of the whole map is on screen.
 * @param rootWidth The width of the whole map on screen. It says how far the view is zoomed in.
 * @param size The smallest spacing between two marks. The finer level has a spacing from
 *   `size` to twice `size`.
 */
export function groundLevels(
  rootLeft: number,
  rootTop: number,
  rootWidth: number,
  size: number,
): GroundLevel[] {
  const usable =
    Number.isFinite(rootLeft) &&
    Number.isFinite(rootTop) &&
    Number.isFinite(rootWidth) &&
    rootWidth > 0 &&
    size > 0 &&
    Math.abs(rootLeft) < MAX_PRECISE_DISTANCE &&
    Math.abs(rootTop) < MAX_PRECISE_DISTANCE;
  if (!usable) return [];
  // The finer level divides the width of the map by a power of two, chosen so that its
  // spacing is at least `size` and less than twice `size`.
  const halvings = Math.floor(Math.log2(rootWidth / size));
  const fine = rootWidth / 2 ** halvings;
  const level = (spacing: number, strength: number): GroundLevel => ({
    spacing,
    offsetX: positiveRemainder(rootLeft, spacing),
    offsetY: positiveRemainder(rootTop, spacing),
    strength,
  });
  // The finer level is invisible when it has just appeared and full when its spacing has
  // doubled. At that moment it is exactly what the coarser level will be one step later.
  return [level(fine * 2, 1), level(fine, fine / size - 1)];
}
