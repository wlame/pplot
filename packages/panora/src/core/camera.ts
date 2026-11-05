/**
 * Camera math.
 *
 * The camera does not store "world coordinates and a zoom level". It stores where ONE node,
 * the anchor, sits on screen. Every other node's position follows from the anchor by
 * multiplying layout fractions. After each move the anchor is re-chosen as the deepest node
 * that covers the whole view.
 *
 * Why: a browser canvas stores coordinates as 32-bit floats, which hold about 7 digits. In a
 * map nested 12 levels deep, absolute coordinates would need far more. With an anchor that
 * covers the view, every number that reaches the canvas is about as large as the view itself.
 *
 * All functions here are pure: they return new objects and change nothing.
 */
import { CARD_RATIO } from "./geometry";
import type { LayoutTable } from "./layout/compute";
import { childrenOf, type MapIndex, ROOT } from "./tree";

/** Where the anchor node's rectangle sits on screen, in CSS pixels. Height follows from the node's ratio. */
export interface Camera {
  /** Node index of the anchor, or ROOT. */
  anchor: number;
  left: number;
  top: number;
  width: number;
}

/** Size of the visible area in CSS pixels. */
export interface Viewport {
  width: number;
  height: number;
}

/** A node's rectangle on screen, in CSS pixels. */
export interface Placement {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** No anchor is ever wider than this on screen. It bounds the numbers given to the canvas. */
export const MAX_ANCHOR_WIDTH_PX = 1_000_000;
/** A node without children that fills the view may be at most this many views wide. */
export const MAX_LEAF_VIEW_FACTOR = 4;
/** The whole map never gets smaller than this share of the view (in its larger direction). */
export const MIN_ROOT_VIEW_FRACTION = 0.4;
/** The map always overlaps at least this share of the view, so it cannot be lost. */
export const KEEP_IN_VIEW_FRACTION = 0.2;

/** A factor this close to 1 counts as "no zoom". */
const FACTOR_EPSILON = 1e-9;

/** The camera before any size or data is known. */
export function initialCamera(): Camera {
  return { anchor: ROOT, left: 0, top: 0, width: 1 };
}

/** Width divided by height of a node's rectangle. */
export function ratioOf(layout: LayoutTable, ix: number): number {
  return ix === ROOT ? layout.rootRatio : CARD_RATIO;
}

/** The anchor's rectangle on screen. */
export function anchorPlacement(camera: Camera, layout: LayoutTable): Placement {
  return {
    left: camera.left,
    top: camera.top,
    width: camera.width,
    height: camera.width / ratioOf(layout, camera.anchor),
  };
}

/** A child's rectangle on screen, given its parent's. */
export function childPlacement(parent: Placement, layout: LayoutTable, childIx: number): Placement {
  const at = childIx * 4;
  const rects = layout.rects;
  return {
    left: parent.left + rects[at]! * parent.width,
    top: parent.top + rects[at + 1]! * parent.height,
    width: rects[at + 2]! * parent.width,
    height: rects[at + 3]! * parent.height,
  };
}

/** The inverse of {@link childPlacement}: a parent's rectangle on screen, given one child's. */
function parentPlacement(child: Placement, layout: LayoutTable, childIx: number): Placement {
  const at = childIx * 4;
  const rects = layout.rects;
  const width = child.width / rects[at + 2]!;
  const height = child.height / rects[at + 3]!;
  return {
    left: child.left - rects[at]! * width,
    top: child.top - rects[at + 1]! * height,
    width,
    height,
  };
}

/**
 * The rectangle on screen of any node (or ROOT).
 * It climbs from the anchor to the closest common ancestor, then descends to the node. This
 * keeps the path short, and therefore exact, for nodes near the anchor.
 */
export function nodePlacement(
  camera: Camera,
  index: MapIndex,
  layout: LayoutTable,
  ix: number,
): Placement {
  // The path from the node up to the root: [ix, parent, grandparent, ..., ROOT].
  const upFromNode: number[] = [];
  for (let at = ix; at !== ROOT; at = index.parent[at]!) upFromNode.push(at);
  upFromNode.push(ROOT);

  // Climb from the anchor until we stand on a node of that path.
  let at = camera.anchor;
  let placement = anchorPlacement(camera, layout);
  let meeting = upFromNode.indexOf(at);
  while (meeting < 0) {
    placement = parentPlacement(placement, layout, at);
    at = index.parent[at]!;
    meeting = upFromNode.indexOf(at);
  }
  // Descend along the path, from the meeting point down to the node.
  for (let i = meeting - 1; i >= 0; i--) {
    placement = childPlacement(placement, layout, upFromNode[i]!);
  }
  return placement;
}

function covers(p: Placement, viewport: Viewport): boolean {
  return (
    p.left <= 0 &&
    p.top <= 0 &&
    p.left + p.width >= viewport.width &&
    p.top + p.height >= viewport.height
  );
}

function isEmpty(viewport: Viewport): boolean {
  return !(viewport.width > 0 && viewport.height > 0);
}

/**
 * Re-chooses the anchor as the deepest node that covers the whole view (ROOT when none
 * does). Nothing moves on screen: the same picture is only described from another node.
 */
export function normalizeAnchor(
  camera: Camera,
  index: MapIndex,
  layout: LayoutTable,
  viewport: Viewport,
): Camera {
  if (isEmpty(viewport)) return camera;
  let anchor = camera.anchor;
  let placement = anchorPlacement(camera, layout);

  // Up: the anchor must cover the view, unless it is the root.
  while (anchor !== ROOT && !covers(placement, viewport)) {
    placement = parentPlacement(placement, layout, anchor);
    anchor = index.parent[anchor]!;
  }
  // Down: while one child covers the view, that child is a better anchor.
  let descended = true;
  while (descended) {
    descended = false;
    for (const child of childrenOf(index, anchor)) {
      const candidate = childPlacement(placement, layout, child);
      if (covers(candidate, viewport)) {
        anchor = child;
        placement = candidate;
        descended = true;
        break;
      }
    }
  }
  if (anchor === camera.anchor) return camera;
  return { anchor, left: placement.left, top: placement.top, width: placement.width };
}

/**
 * A camera that shows one node (or the whole map, for ROOT) centred in the view.
 * `padding` is the free space on each side, as a share of the view's smaller side.
 */
export function fitNode(
  index: MapIndex,
  layout: LayoutTable,
  ix: number,
  viewport: Viewport,
  padding = 0.08,
): Camera {
  if (isEmpty(viewport)) return initialCamera();
  const ratio = ratioOf(layout, ix);
  const margin = padding * Math.min(viewport.width, viewport.height);
  const availableWidth = Math.max(1, viewport.width - 2 * margin);
  const availableHeight = Math.max(1, viewport.height - 2 * margin);
  const width = Math.min(availableWidth, availableHeight * ratio);
  const height = width / ratio;
  const camera: Camera = {
    anchor: ix,
    left: (viewport.width - width) / 2,
    top: (viewport.height - height) / 2,
    width,
  };
  return normalizeAnchor(camera, index, layout, viewport);
}

/** Scales the picture about a screen point. No limits are applied here. */
function zoomAbout(camera: Camera, px: number, py: number, factor: number): Camera {
  return {
    anchor: camera.anchor,
    left: px - (px - camera.left) * factor,
    top: py - (py - camera.top) * factor,
    width: camera.width * factor,
  };
}

/** The widest an anchor may be on screen. A node without children is limited more strictly. */
function widthLimit(index: MapIndex, anchor: number, viewport: Viewport): number {
  const isLeaf = anchor !== ROOT && childrenOf(index, anchor).length === 0;
  if (!isLeaf) return MAX_ANCHOR_WIDTH_PX;
  return MAX_LEAF_VIEW_FACTOR * Math.max(viewport.width, viewport.height * CARD_RATIO);
}

/** Moves the picture back when the map has left the view by more than the allowed share. */
function clampPan(
  camera: Camera,
  index: MapIndex,
  layout: LayoutTable,
  viewport: Viewport,
): Camera {
  const root = nodePlacement(camera, index, layout, ROOT);
  const keepX = viewport.width * KEEP_IN_VIEW_FRACTION;
  const keepY = viewport.height * KEEP_IN_VIEW_FRACTION;
  let dx = 0;
  let dy = 0;
  if (root.left > viewport.width - keepX) dx = viewport.width - keepX - root.left;
  else if (root.left + root.width < keepX) dx = keepX - (root.left + root.width);
  if (root.top > viewport.height - keepY) dy = viewport.height - keepY - root.top;
  else if (root.top + root.height < keepY) dy = keepY - (root.top + root.height);
  if (dx === 0 && dy === 0) return camera;
  return { ...camera, left: camera.left + dx, top: camera.top + dy };
}

/**
 * Zooms by `factor` (above 1 zooms in) while keeping the screen point (px, py) fixed.
 * The factor is reduced when it would break a limit: the map may not become too small, and an
 * anchor may not become too large. Returns the camera unchanged when nothing can be done.
 */
export function applyZoom(
  camera: Camera,
  index: MapIndex,
  layout: LayoutTable,
  viewport: Viewport,
  px: number,
  py: number,
  factor: number,
): Camera {
  if (isEmpty(viewport) || !(Number.isFinite(factor) && factor > 0)) return camera;
  if (!(Number.isFinite(px) && Number.isFinite(py))) return camera;
  let allowed = factor;

  if (allowed < 1) {
    // Zooming out: stop when the whole map reaches its minimum share of the view.
    const root = nodePlacement(camera, index, layout, ROOT);
    const share = Math.max(root.width / viewport.width, root.height / viewport.height);
    allowed = Math.min(1, Math.max(allowed, MIN_ROOT_VIEW_FRACTION / share));
  }
  if (Math.abs(allowed - 1) < FACTOR_EPSILON) return camera;

  let next = normalizeAnchor(zoomAbout(camera, px, py, allowed), index, layout, viewport);
  if (allowed > 1) {
    // Zooming in: stop when the node that would become the anchor reaches its width limit.
    const limit = widthLimit(index, next.anchor, viewport);
    if (next.width > limit) {
      const currentWidth = nodePlacement(camera, index, layout, next.anchor).width;
      allowed = Math.min(allowed, limit / currentWidth);
      if (allowed <= 1 + FACTOR_EPSILON) return camera;
      next = normalizeAnchor(zoomAbout(camera, px, py, allowed), index, layout, viewport);
      if (next.width > widthLimit(index, next.anchor, viewport) * (1 + FACTOR_EPSILON))
        return camera;
    }
  }
  return normalizeAnchor(clampPan(next, index, layout, viewport), index, layout, viewport);
}

/** Moves the picture by (dx, dy) pixels, within the limit that keeps the map in view. */
export function applyPan(
  camera: Camera,
  index: MapIndex,
  layout: LayoutTable,
  viewport: Viewport,
  dx: number,
  dy: number,
): Camera {
  if (isEmpty(viewport) || !(Number.isFinite(dx) && Number.isFinite(dy))) return camera;
  const moved: Camera = { ...camera, left: camera.left + dx, top: camera.top + dy };
  return normalizeAnchor(clampPan(moved, index, layout, viewport), index, layout, viewport);
}
