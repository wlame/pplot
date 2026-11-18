/**
 * The centre of the view: the part of the screen the reader is looking at.
 *
 * It is the view without a margin along every border. Rules that should not react to things
 * near the edge of the screen use it: something "in the centre" is being looked at, and the
 * picture around it should stay as it is.
 */
import type { Viewport } from "./camera";
import type { Box } from "./geometry";

/** The margin of the centre, as a share of the view's width and height, on every side. */
export const CENTRE_INSET = 0.15;

/** The centre rectangle of a view, in CSS pixels. */
export function centreBox(viewport: Viewport, inset = CENTRE_INSET): Box {
  const share = Math.min(0.5, Math.max(0, inset));
  return {
    x: viewport.width * share,
    y: viewport.height * share,
    w: viewport.width * (1 - 2 * share),
    h: viewport.height * (1 - 2 * share),
  };
}

/** True when the screen point (x, y) lies in the centre of the view. */
export function inCentre(x: number, y: number, viewport: Viewport, inset = CENTRE_INSET): boolean {
  const box = centreBox(viewport, inset);
  return x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h;
}

/** True when the rectangle touches the centre of the view. All values are CSS pixels. */
export function touchesCentre(
  left: number,
  top: number,
  width: number,
  height: number,
  viewport: Viewport,
  inset = CENTRE_INSET,
): boolean {
  const box = centreBox(viewport, inset);
  return (
    left <= box.x + box.w && left + width >= box.x && top <= box.y + box.h && top + height >= box.y
  );
}
