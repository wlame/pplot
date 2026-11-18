/**
 * Search: finds nodes by what a reader would type.
 */
import { labelOf, type MapIndex } from "./tree";

/** Default number of results. */
export const DEFAULT_SEARCH_LIMIT = 20;

/**
 * Finds the nodes whose label or id contains the text, ignoring upper and lower case.
 *
 * Results are ordered by how good the match is: a label that equals the text, then a label
 * that starts with it, then a label that contains it, then a match in the id only. Within
 * one group, nodes nearer the top of the map come first, then declared order.
 *
 * @returns Node indexes, at most `limit`. An empty or blank text finds nothing.
 */
export function findNodes(index: MapIndex, text: string, limit = DEFAULT_SEARCH_LIMIT): number[] {
  const wanted = text.trim().toLowerCase();
  if (wanted === "" || !(limit > 0)) return [];
  const found: Array<[rank: number, depth: number, ix: number]> = [];
  index.nodes.forEach((node, ix) => {
    const label = labelOf(node).toLowerCase();
    let rank = -1;
    if (label === wanted) rank = 0;
    else if (label.startsWith(wanted)) rank = 1;
    else if (label.includes(wanted)) rank = 2;
    else if (node.id.toLowerCase().includes(wanted)) rank = 3;
    if (rank >= 0) found.push([rank, index.depth[ix]!, ix]);
  });
  found.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  return found.slice(0, limit).map((entry) => entry[2]);
}
