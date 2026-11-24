/**
 * The layout strategy contract.
 *
 * A strategy arranges the direct children of ONE container. It knows nothing about the rest
 * of the map. It works in its own abstract units; the caller scales the result to fit.
 */
import type { LayoutConfig } from "../config";
import type { LayoutHints } from "../types";

/** One child as a strategy sees it. */
export interface LayoutChild {
  /** Relative size, already cleaned: always a finite number above 0. */
  weight: number;
  /** Width divided by height of the child's card. */
  ratio: number;
  /** The lane that the author gave the child, when there is one. Used by the lanes strategy. */
  lane?: string;
}

/** A link between two children of the same container, merged from all links below them. */
export interface SiblingLink {
  /** Positions in the `children` list. */
  from: number;
  to: number;
  weight: number;
}

/** Everything a strategy receives. */
export interface LayoutRequest {
  /** Width divided by height of the space to fill. A strategy may use it to pick a good arrangement. */
  targetRatio: number;
  children: readonly LayoutChild[];
  links: readonly SiblingLink[];
  hints: LayoutHints;
  /** The layout settings in force. A strategy uses the defaults when they are not given. */
  settings?: LayoutConfig;
}

/**
 * A layout strategy: a pure function from a request to rectangles.
 * Returns four numbers per child (x, y, width, height), in the order of `children`, in the
 * strategy's own units. Float64Array is a fixed-size array of 64-bit floats.
 *
 * A strategy may add one more rectangle after those of the children: the room it needs,
 * when that is more than the box around the children. The lanes strategy uses it to keep
 * the title strips and the edges of its bands free. The room is fitted into the container;
 * it is not stored.
 */
export type LayoutStrategy = (request: LayoutRequest) => Float64Array;
