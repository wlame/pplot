/**
 * Tags: labels that an author puts on nodes and links, arranged as a tree.
 *
 * A tag is a path of names joined by "/", for example "scenario/checkout". The part before
 * the last "/" is its parent, so tags form a tree without any extra declaration. A map may
 * also declare tags (`tags` at the top of the map) to give them a label, a description and
 * an order. Choosing a tag also chooses everything below it.
 */
import type { MapIndex } from "./tree";
import type { CompiledMap, TagDef } from "./types";

/** One tag of the tree. */
export interface TagInfo {
  /** The full path, for example "scenario/checkout". */
  id: string;
  /** The text to show: the declared label, or the last name of the path. */
  label: string;
  description?: string;
  /** Position of the parent in the tree's list, or -1 at the top. */
  parent: number;
  /** Positions of the tags directly below, in display order. */
  children: number[];
  depth: number;
  /** How many nodes and links carry this tag or a tag below it. */
  nodeCount: number;
  linkCount: number;
}

/** All tags of a map. */
export interface TagTree {
  /** Every tag. A parent always comes before its children. */
  tags: TagInfo[];
  ixById: Map<string, number>;
  /** Positions of the tags at the top, in display order. */
  top: number[];
}

/** Brings a tag into its plain form: names trimmed, empty names dropped. "" when nothing is left. */
export function normalizeTag(tag: unknown): string {
  if (typeof tag !== "string") return "";
  return tag
    .split("/")
    .map((name) => name.trim())
    .filter((name) => name !== "")
    .join("/");
}

/** The usable tags of a node or link, each in its plain form, without repeats. */
export function tagsOf(item: { tags?: unknown }): string[] {
  if (!Array.isArray(item.tags)) return [];
  const result: string[] = [];
  for (const tag of item.tags) {
    const plain = normalizeTag(tag);
    if (plain !== "" && !result.includes(plain)) result.push(plain);
  }
  return result;
}

/**
 * Builds the tag tree of a map from the declared tags and from every tag in use.
 * Declared tags come first, in declared order; other tags follow in alphabetical order.
 */
export function buildTagTree(map: CompiledMap): TagTree {
  const tags: TagInfo[] = [];
  const ixById = new Map<string, number>();
  const top: number[] = [];

  /** Returns the position of a tag, adding it and its ancestors when they are new. */
  const ensure = (id: string): number => {
    const known = ixById.get(id);
    if (known !== undefined) return known;
    const cut = id.lastIndexOf("/");
    const parent = cut < 0 ? -1 : ensure(id.slice(0, cut));
    const ix = tags.length;
    tags.push({
      id,
      label: id.slice(cut + 1),
      parent,
      children: [],
      depth: parent < 0 ? 0 : tags[parent]!.depth + 1,
      nodeCount: 0,
      linkCount: 0,
    });
    ixById.set(id, ix);
    (parent < 0 ? top : tags[parent]!.children).push(ix);
    return ix;
  };

  const declared: unknown[] = Array.isArray(map.tags) ? map.tags : [];
  for (const entry of declared) {
    if (typeof entry !== "object" || entry === null) continue;
    const def = entry as TagDef;
    const id = normalizeTag(def.id);
    if (id === "") continue;
    const info = tags[ensure(id)]!;
    if (typeof def.label === "string" && def.label !== "") info.label = def.label;
    if (typeof def.description === "string") info.description = def.description;
  }

  // Tags that are only used, never declared, are added in alphabetical order.
  const used = new Set<string>();
  for (const node of map.nodes) for (const tag of tagsOf(node)) used.add(tag);
  for (const link of map.links ?? []) for (const tag of tagsOf(link)) used.add(tag);
  for (const id of [...used].sort()) ensure(id);

  // Count each node and link once for each of its tags and once for every tag above them.
  const count = (items: ReadonlyArray<{ tags?: unknown }>, field: "nodeCount" | "linkCount") => {
    for (const item of items) {
      const counted = new Set<number>();
      for (const tag of tagsOf(item)) {
        for (let at = ixById.get(tag) ?? -1; at >= 0; at = tags[at]!.parent) counted.add(at);
      }
      for (const ix of counted) tags[ix]![field]++;
    }
  };
  count(map.nodes, "nodeCount");
  count(map.links ?? [], "linkCount");
  return { tags, ixById, top };
}

/** True when `tag` is one of the chosen tags or lies below one of them. */
export function isChosen(tag: string, chosen: ReadonlySet<string>): boolean {
  if (chosen.has(tag)) return true;
  for (let cut = tag.lastIndexOf("/"); cut > 0; cut = tag.lastIndexOf("/", cut - 1)) {
    if (chosen.has(tag.slice(0, cut))) return true;
  }
  return false;
}

/** True when the node or link carries a chosen tag, or a tag below a chosen one. */
export function carriesChosen(item: { tags?: unknown }, chosen: ReadonlySet<string>): boolean {
  if (chosen.size === 0) return false;
  return tagsOf(item).some((tag) => isChosen(tag, chosen));
}

/** What the chosen tags mark in a map. */
export interface TagMarks {
  /** Indexes of the nodes that carry a chosen tag. */
  nodes: number[];
  /**
   * One flag per link of the map (by its position in the map's `links` list): 1 when the
   * link carries a chosen tag. Null when no link does.
   */
  links: Uint8Array | null;
}

/**
 * Finds what the chosen tags mark.
 *
 * When at least one link carries a chosen tag, the tags describe a path through the map (a
 * scenario): the marked links are what matters, and their ends count as marked nodes too.
 * When no link carries one, the tags describe a set of nodes.
 */
export function marksOfTags(
  index: MapIndex,
  map: CompiledMap,
  chosen: ReadonlySet<string>,
): TagMarks {
  const nodes = new Set<number>();
  index.nodes.forEach((node, ix) => {
    if (carriesChosen(node, chosen)) nodes.add(ix);
  });
  const source = map.links ?? [];
  let links: Uint8Array | null = null;
  source.forEach((link, position) => {
    if (!carriesChosen(link, chosen)) return;
    links ??= new Uint8Array(source.length);
    links[position] = 1;
    for (const end of [link.from, link.to]) {
      const ix = index.ixById.get(end);
      if (ix !== undefined) nodes.add(ix);
    }
  });
  return { nodes: [...nodes], links };
}
