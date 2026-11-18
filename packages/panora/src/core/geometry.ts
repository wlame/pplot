/**
 * Shape constants shared by layout, camera and drawing.
 *
 * Every card has the same width-to-height ratio. A node's shape never depends on where its
 * parent places it, which is what keeps one container's layout independent of all others.
 */

/** Width divided by height of every card. */
export const CARD_RATIO = 1.6;

/** Share of a container's height taken by the header band that shows its title. */
export const HEADER_FRACTION = 0.14;

/** Free space around a container's content, as a share of the container's width. */
const CONTENT_PADDING = 0.04;

/** A rectangle with named sides. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * The part of a container where its children are placed, as fractions of the container's
 * rectangle. The vertical padding is multiplied by the card ratio so that it has the same
 * size in pixels as the horizontal padding.
 */
export const CONTENT_BOX: Readonly<Box> = Object.freeze({
  x: CONTENT_PADDING,
  y: HEADER_FRACTION + CONTENT_PADDING * CARD_RATIO,
  w: 1 - 2 * CONTENT_PADDING,
  h: 1 - HEADER_FRACTION - 2 * CONTENT_PADDING * CARD_RATIO,
});

/** Width divided by height of the content box, in pixels. */
export const CONTENT_RATIO = (CARD_RATIO * CONTENT_BOX.w) / CONTENT_BOX.h;

/** A child of weight 1 is never wider than this share of its container. */
export const MAX_CHILD_WIDTH_FRACTION = 0.56;

/** Limits `value` to the range from `low` to `high`. */
export function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}
