/**
 * The visible-node walk: visits the nodes that are on screen and large enough to matter.
 * Drawing uses it, and later hit testing will too, so both always agree on what is visible.
 */
import { anchorPlacement, type Camera, type Viewport } from "./camera";
import type { LayoutTable } from "./layout/compute";
import { childrenOf, type MapIndex, ROOT } from "./tree";

/** A node narrower than this on screen is skipped together with everything inside it. */
export const MIN_DRAW_PX = 3;

/** A card narrower than this on screen shows no text. */
export const MIN_LABEL_PX = 60;

/**
 * Called once per visible node with its rectangle on screen, in CSS pixels.
 * Return `false` to skip the node's children.
 */
export type Visit = (
  ix: number,
  left: number,
  top: number,
  width: number,
  height: number,
) => boolean | undefined;

/**
 * Calls `visit` for each node that intersects the view and is at least {@link MIN_DRAW_PX}
 * wide. A parent is visited before its children, and siblings in declared order.
 *
 * The walk starts at the camera's anchor. Because the anchor covers the whole view, nothing
 * outside the anchor can be visible. The anchor itself is visited unless it is the root.
 *
 * Positions are passed as plain numbers, not objects, so that a frame creates no garbage.
 */
export function walkVisible(
  index: MapIndex,
  layout: LayoutTable,
  camera: Camera,
  viewport: Viewport,
  visit: Visit,
): void {
  const rects = layout.rects;

  function walkChildren(parent: number, left: number, top: number, width: number, height: number) {
    for (const child of childrenOf(index, parent)) {
      const at = child * 4;
      walkNode(
        child,
        left + rects[at]! * width,
        top + rects[at + 1]! * height,
        rects[at + 2]! * width,
        rects[at + 3]! * height,
      );
    }
  }

  function walkNode(ix: number, left: number, top: number, width: number, height: number) {
    if (width < MIN_DRAW_PX) return;
    const offScreen =
      left >= viewport.width || top >= viewport.height || left + width <= 0 || top + height <= 0;
    if (offScreen) return;
    if (visit(ix, left, top, width, height) === false) return;
    walkChildren(ix, left, top, width, height);
  }

  const anchor = anchorPlacement(camera, layout);
  if (camera.anchor === ROOT) {
    walkChildren(ROOT, anchor.left, anchor.top, anchor.width, anchor.height);
  } else {
    walkNode(camera.anchor, anchor.left, anchor.top, anchor.width, anchor.height);
  }
}
