/**
 * The layout strategy contract and the registry of strategies.
 *
 * A strategy arranges the direct children of ONE container. It knows nothing about the rest
 * of the map. It works in its own abstract units; the caller scales the result to fit.
 */
import type { LayoutHints } from "../types";

/** One child as a strategy sees it. */
export interface LayoutChild {
  /** Relative size, already cleaned: always a finite number above 0. */
  weight: number;
  /** Width divided by height of the child's card. */
  ratio: number;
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
}

/**
 * A layout strategy: a pure function from a request to rectangles.
 * Returns four numbers per child (x, y, width, height), in the order of `children`, in the
 * strategy's own units. Float64Array is a fixed-size array of 64-bit floats.
 */
export type LayoutStrategy = (request: LayoutRequest) => Float64Array;

const registry = new Map<string, LayoutStrategy>();

/** Makes a strategy available under a name. A later registration replaces an earlier one. */
export function registerLayout(name: string, strategy: LayoutStrategy): void {
  registry.set(name, strategy);
}

/** Returns the strategy registered under a name, if any. */
export function getLayout(name: string): LayoutStrategy | undefined {
  return registry.get(name);
}
