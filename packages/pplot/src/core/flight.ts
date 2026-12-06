/**
 * Flights: smooth camera moves from one view to another (fly into a card, go up, restore a view).
 *
 * A flight is a pure function of a progress value from 0 to 1. The element supplies the
 * clock; this file only does the geometry.
 */
import { type Camera, nodePlacement } from "./camera";
import { DEFAULT_CONFIG, type FlightConfig } from "./config";
import { clamp } from "./geometry";
import type { LayoutTable } from "./layout/compute";
import { lowestCommonAncestor, type MapIndex } from "./tree";

export interface Flight {
  /** Suggested length in milliseconds: longer for a larger change of scale. */
  durationMs: number;
  /** The camera at progress `t` (0 = start, 1 = end). Not normalised: pass it to `normalizeAnchor`. */
  at(t: number): Camera;
}

/** A scale ratio this close to 1 is treated as "no zoom", which avoids dividing by almost zero. */
const SAME_SCALE_EPSILON = 1e-9;

/** Starts slowly, ends slowly. Maps 0..1 to 0..1. */
export function easeInOut(t: number): number {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
}

/**
 * Builds the flight between two cameras.
 *
 * Both cameras are first described by the same node: the closest common ancestor of their
 * anchors. The scale is then interpolated logarithmically (each instant multiplies the scale
 * by the same amount, which looks like constant speed). Every move that changes the scale
 * has exactly one screen point that stays in place; the picture zooms about that point.
 */
export function flightBetween(
  from: Camera,
  to: Camera,
  index: MapIndex,
  layout: LayoutTable,
  timing: FlightConfig = DEFAULT_CONFIG.flight,
): Flight {
  const anchor = lowestCommonAncestor(index, from.anchor, to.anchor);
  const start = nodePlacement(from, index, layout, anchor);
  const end = nodePlacement(to, index, layout, anchor);
  const ratio = end.width / start.width;
  const usable = Number.isFinite(ratio) && ratio > 0;
  const sameScale = !usable || Math.abs(ratio - 1) < SAME_SCALE_EPSILON;

  // The fixed point F satisfies: F - end.left = (F - start.left) * ratio.
  const fixedX = sameScale ? 0 : (end.left - start.left * ratio) / (1 - ratio);
  const fixedY = sameScale ? 0 : (end.top - start.top * ratio) / (1 - ratio);

  const doublings = usable ? Math.abs(Math.log2(ratio)) : 0;
  const durationMs = clamp(
    timing.minMs + timing.msPerDoubling * doublings,
    timing.minMs,
    timing.maxMs,
  );

  return {
    durationMs,
    at(t: number): Camera {
      if (t <= 0) return from;
      if (t >= 1) return to;
      if (sameScale) {
        return {
          anchor,
          left: start.left + (end.left - start.left) * t,
          top: start.top + (end.top - start.top) * t,
          width: start.width,
        };
      }
      const scale = ratio ** t; // Logarithmic interpolation of the scale.
      return {
        anchor,
        left: fixedX - (fixedX - start.left) * scale,
        top: fixedY - (fixedY - start.top) * scale,
        width: start.width * scale,
      };
    },
  };
}
