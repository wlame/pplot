/**
 * The minimap: a small picture of the whole map with a frame that shows where the view is.
 *
 * Everything here is in "map shares": a position is a share of the width and of the height
 * of the whole map, from 0 to 1. The minimap is small, so these numbers stay small and
 * exact however far the reader has zoomed in.
 */
import type { LayoutTable } from "./layout/compute";
import { type MapIndex, ROOT } from "./tree";

/** A rectangle in map shares. */
export interface ShareRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** One node on the minimap. */
export interface MinimapNode extends ShareRect {
  /** Index of the node. */
  ix: number;
  /** 0 for a top-level node. */
  depth: number;
}

/**
 * The nodes that the minimap shows, with their places on the whole map: every node down to
 * `maxDepth`, outer nodes first. Call it once per map; the result does not depend on the view.
 */
export function minimapNodes(
  index: MapIndex,
  layout: LayoutTable,
  maxDepth: number,
): MinimapNode[] {
  const placed = new Map<number, MinimapNode>();
  const result: MinimapNode[] = [];
  /** Places the children of one container, then goes on inside each of them. */
  const place = (children: readonly number[], parent: ShareRect, depth: number) => {
    if (depth > maxDepth) return;
    for (const ix of children) {
      const at = ix * 4;
      const node: MinimapNode = {
        ix,
        depth,
        x: parent.x + layout.rects[at]! * parent.w,
        y: parent.y + layout.rects[at + 1]! * parent.h,
        w: layout.rects[at + 2]! * parent.w,
        h: layout.rects[at + 3]! * parent.h,
      };
      placed.set(ix, node);
      result.push(node);
    }
    for (const ix of children) place(index.children[ix]!, placed.get(ix)!, depth + 1);
  };
  place(index.topLevel, { x: 0, y: 0, w: 1, h: 1 }, 0);
  // Outer nodes first, so that inner nodes are drawn over them.
  return result.sort((a, b) => a.depth - b.depth);
}

/**
 * The part of the map that the view shows, in map shares. It may reach outside 0 to 1 when
 * the view shows ground around the map.
 *
 * @param root Where the whole map is on screen: its left, top, width and height in pixels.
 */
export function viewOnMap(
  root: { left: number; top: number; width: number; height: number },
  viewport: { width: number; height: number },
): ShareRect {
  return {
    x: -root.left / root.width,
    y: -root.top / root.height,
    w: viewport.width / root.width,
    h: viewport.height / root.height,
  };
}

/**
 * How far the picture must move on screen, in pixels, so that a point of the map comes to
 * the middle of the view. The point is given in map shares.
 */
export function moveToShow(
  point: { x: number; y: number },
  root: { left: number; top: number; width: number; height: number },
  viewport: { width: number; height: number },
): { dx: number; dy: number } {
  return {
    dx: viewport.width / 2 - (root.left + point.x * root.width),
    dy: viewport.height / 2 - (root.top + point.y * root.height),
  };
}

/** The path from the top of the map to a node: the outermost container first, the node last. */
export function pathTo(index: MapIndex, node: number): number[] {
  const path: number[] = [];
  for (let at = node; at !== ROOT && at >= 0; at = index.parent[at]!) path.unshift(at);
  return path;
}
