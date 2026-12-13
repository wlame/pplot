/**
 * Search: finds nodes by what a reader would type.
 */
import { ownerOf, statusOf } from "./status";
import { isChosen, tagsOf } from "./tags";
import { labelOf, type MapIndex } from "./tree";
import type { MapNode } from "./types";

/** Default number of results. */
export const DEFAULT_SEARCH_LIMIT = 20;

/**
 * The properties a search can ask for, written as `name:value` in the search text. Each
 * has the test of one node, and one line for the help. Values are compared without regard
 * to upper and lower case.
 */
export const SEARCH_PROPERTIES: Readonly<
  Record<string, { does: string; test(node: MapNode, value: string): boolean }>
> = {
  kind: {
    does: "the kind written on the item: kind:database",
    test: (node, value) => typeof node.kind === "string" && node.kind.toLowerCase() === value,
  },
  tag: {
    does: "a tag of the item, or a tag below it: tag:team/payments",
    test: (node, value) =>
      tagsOf(node).some((tag) => isChosen(tag.toLowerCase(), new Set([value]))),
  },
  owner: {
    does: "a part of the owner's name: owner:payments",
    test: (node, value) => ownerOf(node)?.name.toLowerCase().includes(value) ?? false,
  },
  status: {
    does: "the state of the item: status:error",
    test: (node, value) => statusOf(node) === value,
  },
  in: {
    does: "the items inside a node, by its id: in:shop/api",
    test: (node, value) => node.id.toLowerCase().startsWith(`${value}/`),
  },
  lane: {
    does: "a part of the lane's name: lane:storage",
    test: (node, value) => typeof node.lane === "string" && node.lane.toLowerCase().includes(value),
  },
};

/** One line that names the properties, for the search box. */
export const SEARCH_HELP = `Search by name. Narrow it with ${Object.keys(SEARCH_PROPERTIES)
  .map((name) => `${name}:`)
  .join(", ")} (for example "kind:database owner:payments").`;

/** A search text in its parts: the words to find in names, and the properties asked for. */
interface Query {
  text: string;
  properties: Array<[name: string, value: string]>;
}

/** Splits a search text. A word `name:value` with a known name is a property. */
function readQuery(written: string): Query {
  const words: string[] = [];
  const properties: Query["properties"] = [];
  for (const word of written.trim().toLowerCase().split(/\s+/)) {
    const cut = word.indexOf(":");
    const name = cut > 0 ? word.slice(0, cut) : "";
    const value = word.slice(cut + 1);
    if (Object.hasOwn(SEARCH_PROPERTIES, name) && value !== "") properties.push([name, value]);
    else if (word !== "") words.push(word);
  }
  return { text: words.join(" "), properties };
}

/**
 * Finds the nodes whose label or id contains the text, ignoring upper and lower case. A
 * word `name:value` asks for a property (see `SEARCH_PROPERTIES`); every property must
 * hold, and the other words are the text. With properties only, every node that has them
 * is found.
 *
 * Results are ordered by how good the match is: a label that equals the text, then a label
 * that starts with it, then a label that contains it, then a match in the id only. Within
 * one group, nodes nearer the top of the map come first, then declared order.
 *
 * @returns Node indexes, at most `limit`. An empty or blank text finds nothing.
 */
export function findNodes(index: MapIndex, text: string, limit = DEFAULT_SEARCH_LIMIT): number[] {
  const { text: wanted, properties } = readQuery(text);
  if ((wanted === "" && properties.length === 0) || !(limit > 0)) return [];
  const found: Array<[rank: number, depth: number, ix: number]> = [];
  index.nodes.forEach((node, ix) => {
    if (!properties.every(([name, value]) => SEARCH_PROPERTIES[name]!.test(node, value))) return;
    const label = labelOf(node).toLowerCase();
    let rank = -1;
    if (wanted === "" || label === wanted) rank = 0;
    else if (label.startsWith(wanted)) rank = 1;
    else if (label.includes(wanted)) rank = 2;
    else if (node.id.toLowerCase().includes(wanted)) rank = 3;
    if (rank >= 0) found.push([rank, index.depth[ix]!, ix]);
  });
  found.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  return found.slice(0, limit).map((entry) => entry[2]);
}
