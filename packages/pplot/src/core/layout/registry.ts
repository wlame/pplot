/**
 * The registry of layout strategies, by name.
 *
 * The built-in strategies are part of the registry's initial value. They are NOT added by a
 * separate "import for its side effect": a bundler is allowed to drop such an import from a
 * package that declares itself free of side effects, and the strategy would be missing.
 */
import { gridLayout } from "./grid";
import { lanesLayout } from "./lanes";
import { layeredLayout } from "./layered";
import type { LayoutStrategy } from "./strategy";
import { treeLayout } from "./tree";

const strategies = new Map<string, LayoutStrategy>([
  ["grid", gridLayout],
  ["layered", layeredLayout],
  ["lanes", lanesLayout],
  ["tree", treeLayout],
]);

/** Makes a strategy available under a name. A later registration replaces an earlier one. */
export function registerLayout(name: string, strategy: LayoutStrategy): void {
  strategies.set(name, strategy);
}

/** Returns the strategy registered under a name, if any. */
export function getLayout(name: string): LayoutStrategy | undefined {
  return strategies.get(name);
}
