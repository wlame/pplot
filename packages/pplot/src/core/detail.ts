/**
 * Level of detail: how "open" a container is, as a number from 0 (a closed card) to 1 (a
 * frame around its visible children).
 *
 * Openness depends only on the container's current size on screen. It has no memory, so
 * zooming out is the exact reverse of zooming in, and a saved view always looks the same.
 * Drawing, hit testing and link ends all read this one number, so they cannot disagree.
 */
import { anchorPlacement, type Camera, type Viewport } from "./camera";
import { clamp } from "./geometry";
import type { LayoutTable } from "./layout/compute";
import { childrenOf, type MapIndex, ROOT } from "./tree";
import { MIN_DRAW_PX } from "./visit";

/** Tunable thresholds of the level of detail. */
export interface DetailSettings {
  /** A container starts to open when it covers this share of the view. */
  openStart: number;
  /** A container is fully open when it covers this share of the view. */
  openEnd: number;
  /** Opening never starts below this card width in pixels, however small the view is. */
  minOpenPx: number;
  /** Opening always starts at or below this card width in pixels, however large the view is. */
  maxOpenPx: number;
}

export const DEFAULT_DETAIL: Readonly<DetailSettings> = Object.freeze({
  openStart: 0.24,
  openEnd: 0.4,
  minOpenPx: 220,
  maxOpenPx: 640,
});

/** Opening never starts above this share of the view, so a view-filling node is always open. */
const MAX_START_SHARE = 0.6;
const MAX_END_SHARE = 0.95;

/** Content fainter than this is not drawn and cannot be clicked. */
export const MIN_VISIBLE_ALPHA = 0.02;

/** A node narrower than this on screen cannot be hovered or clicked. */
export const MIN_HIT_PX = 8;

/**
 * From this openness on, a container counts as a frame and is drawn below the arrows. A
 * node that is less open is a card, drawn above them.
 */
export const FRAME_OPENNESS = 0.5;

/** A container counts as "entered" for hit testing from this openness on. */
export const ENTERED_OPENNESS = 0.5;

/** Children start to appear when their container is this open. */
const CHILDREN_APPEAR_FROM = 0.3;

/**
 * How visible the children of a container are, for its openness. Children appear in the
 * later part of the opening, after the container's own title has moved out of their way.
 */
export function childVisibility(open: number): number {
  return smoothstep((open - CHILDREN_APPEAR_FROM) / (1 - CHILDREN_APPEAR_FROM));
}

/** Smooth S-curve from 0 to 1: slow start, slow end, no sudden change of speed. */
function smoothstep(t: number): number {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

/**
 * Openness of a container that is `width` by `height` pixels on screen.
 * The size is measured as a share of the view, in whichever direction is larger.
 */
export function openness(
  width: number,
  height: number,
  viewport: Viewport,
  settings: DetailSettings = DEFAULT_DETAIL,
): number {
  if (!(viewport.width > 0 && viewport.height > 0)) return 0;
  const share = Math.max(width / viewport.width, height / viewport.height);
  // The pixel limits are converted to shares of this view, then applied to the start.
  const startShare = Math.min(
    MAX_START_SHARE,
    clamp(
      settings.openStart,
      settings.minOpenPx / viewport.width,
      settings.maxOpenPx / viewport.width,
    ),
  );
  const band = Math.max(1e-6, settings.openEnd / settings.openStart - 1);
  const endShare = Math.min(MAX_END_SHARE, startShare * (1 + band));
  return smoothstep((share - startShare) / Math.max(1e-6, endShare - startShare));
}

/**
 * Called once per visible node.
 * `alpha` is how visible the node is (1 = solid), inherited from the openness of its
 * ancestors. `open` is the node's own openness; it is 0 for a node without children.
 */
export type DetailVisit = (
  ix: number,
  left: number,
  top: number,
  width: number,
  height: number,
  alpha: number,
  open: number,
) => void;

/**
 * Visits the nodes that are on screen, large enough and visible enough to draw, parents
 * before children. A container's children are visited only while the container is at least
 * partly open, and they inherit its openness as their alpha.
 */
export function walkDetail(
  index: MapIndex,
  layout: LayoutTable,
  camera: Camera,
  viewport: Viewport,
  settings: DetailSettings,
  visit: DetailVisit,
): void {
  const rects = layout.rects;

  function walkChildren(parent: number, l: number, t: number, w: number, h: number, alpha: number) {
    for (const child of childrenOf(index, parent)) {
      const at = child * 4;
      walkNode(
        child,
        l + rects[at]! * w,
        t + rects[at + 1]! * h,
        rects[at + 2]! * w,
        rects[at + 3]! * h,
        alpha,
      );
    }
  }

  function walkNode(ix: number, l: number, t: number, w: number, h: number, alpha: number) {
    if (w < MIN_DRAW_PX) return;
    if (l >= viewport.width || t >= viewport.height || l + w <= 0 || t + h <= 0) return;
    const open = index.children[ix]!.length > 0 ? openness(w, h, viewport, settings) : 0;
    visit(ix, l, t, w, h, alpha, open);
    const childAlpha = alpha * childVisibility(open);
    if (childAlpha >= MIN_VISIBLE_ALPHA) walkChildren(ix, l, t, w, h, childAlpha);
  }

  const anchor = anchorPlacement(camera, layout);
  if (camera.anchor === ROOT) {
    walkChildren(ROOT, anchor.left, anchor.top, anchor.width, anchor.height, 1);
  } else {
    walkNode(camera.anchor, anchor.left, anchor.top, anchor.width, anchor.height, 1);
  }
}

/**
 * The deepest node under the screen point (px, py), or null.
 * The search enters a container only when it is mostly open, and ignores nodes that are too
 * small or too faint to be a fair target.
 */
export function hitTest(
  index: MapIndex,
  layout: LayoutTable,
  camera: Camera,
  viewport: Viewport,
  settings: DetailSettings,
  px: number,
  py: number,
): number | null {
  let hit: number | null = null;
  // Depth of the deepest container that is not "entered" on the current path; nodes below it are ignored.
  let blockedBelowDepth = Number.POSITIVE_INFINITY;
  walkDetail(index, layout, camera, viewport, settings, (ix, l, t, w, h, _alpha, open) => {
    const depth = index.depth[ix]!;
    // The walk is depth-first: reaching a node at or above the blocking depth means we left that subtree.
    if (depth <= blockedBelowDepth) blockedBelowDepth = Number.POSITIVE_INFINITY;
    if (depth > blockedBelowDepth) return;
    const isContainer = index.children[ix]!.length > 0;
    if (isContainer && open < ENTERED_OPENNESS) blockedBelowDepth = depth;
    if (w < MIN_HIT_PX) return;
    if (px >= l && px < l + w && py >= t && py < t + h) hit = ix;
  });
  return hit;
}

/**
 * Where the reader "is": the deepest container that is mostly open and contains the centre
 * of the view. Returns the root index when no container qualifies.
 */
export function locationOf(
  index: MapIndex,
  layout: LayoutTable,
  camera: Camera,
  viewport: Viewport,
  settings: DetailSettings,
): number {
  const cx = viewport.width / 2;
  const cy = viewport.height / 2;
  let location = ROOT;
  // Depth-first order guarantees that a deeper match is found after its parent.
  walkDetail(index, layout, camera, viewport, settings, (ix, l, t, w, h, _alpha, open) => {
    if (open < ENTERED_OPENNESS) return;
    if (cx < l || cx >= l + w || cy < t || cy >= t + h) return;
    // Only accept a node whose parent was accepted too (or a top-level or anchor node).
    const parent = index.parent[ix]!;
    if (parent === location || location === ROOT) location = ix;
  });
  return location;
}
