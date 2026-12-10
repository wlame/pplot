/**
 * Which arrows a map draws: all of them, only those of the chosen processes, or none.
 *
 * A well-built system still has many links, and with all of them on screen a map becomes a
 * web of lines. A process (a request path, a pipeline, a saga) is a tag on links:
 * `scenario/checkout`. In the mode "processes", the map draws only the arrows of the chosen
 * processes; the other links are left out before the arrows are routed, so they take no
 * ports, push no other arrow aside and count in no merged arrow. In the mode "none", the map
 * shows only its structure.
 *
 * In both modes the selected item keeps its own arrows: the reader can always see what one
 * item is connected to. A hovered item does not, so arrows do not come and go while the
 * pointer moves across the map.
 */
import { isAncestorOrSelf, type LinkTable } from "./links";
import { tagsOf, type TagTree } from "./tags";
import type { MapIndex } from "./tree";
import type { MapLink } from "./types";

/** The arrow modes, in the order of the menu. */
export const ARROW_MODES = ["all", "processes", "none"] as const;
/** Which arrows the map draws. */
export type ArrowMode = (typeof ARROW_MODES)[number];

/** The menu text of each mode. */
export const ARROW_MODE_LABELS: Readonly<Record<ArrowMode, string>> = {
  all: "All arrows",
  processes: "Processes only",
  none: "No arrows",
};

/** True for a value that names an arrow mode. Map data is untrusted. */
export function isArrowMode(value: unknown): value is ArrowMode {
  return typeof value === "string" && (ARROW_MODES as readonly string[]).includes(value);
}

/** The mode after `mode` in the menu, back to the first after the last. */
export function nextArrowMode(mode: ArrowMode): ArrowMode {
  return ARROW_MODES[(ARROW_MODES.indexOf(mode) + 1) % ARROW_MODES.length]!;
}

/** One process of a map: a tag that links carry. */
export interface ProcessInfo {
  /** The tag, for example "scenario/checkout". */
  tag: string;
  label: string;
  description?: string;
  /** How many links carry the tag. */
  linkCount: number;
}

/**
 * The processes of a map: the tags that at least one link carries itself (not only a tag
 * below them), in the order of the tag tree: declared tags first, in their declared order.
 */
export function processesOf(tree: TagTree, links: readonly MapLink[]): ProcessInfo[] {
  const counts = new Map<string, number>();
  for (const link of links) {
    for (const tag of tagsOf(link)) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  const result: ProcessInfo[] = [];
  const visit = (ix: number) => {
    const info = tree.tags[ix]!;
    const count = counts.get(info.id);
    if (count !== undefined) {
      const process: ProcessInfo = { tag: info.id, label: info.label, linkCount: count };
      if (info.description !== undefined) process.description = info.description;
      result.push(process);
    }
    for (const child of info.children) visit(child);
  };
  for (const ix of tree.top) visit(ix);
  return result;
}

/**
 * Which links may be drawn: one flag per link of the table (1 = drawn), or null when every
 * link may be drawn (the mode "all").
 *
 * @param marked One flag per link of the map's `links` list (by `LinkTable.original`): 1
 *   for a link of a chosen process or condition. Null when nothing is chosen.
 * @param selected The selected node, whose own links are always drawn, or null.
 */
export function drawnLinks(
  index: MapIndex,
  links: LinkTable,
  mode: ArrowMode,
  marked: Uint8Array | null,
  selected: number | null,
): Uint8Array | null {
  if (mode === "all") return null;
  const drawn = new Uint8Array(links.count);
  for (let i = 0; i < links.count; i++) {
    const isMarked = mode === "processes" && marked?.[links.original[i]!] === 1;
    const touchesSelected =
      selected !== null &&
      (isAncestorOrSelf(index, selected, links.from[i]!) ||
        isAncestorOrSelf(index, selected, links.to[i]!));
    if (isMarked || touchesSelected) drawn[i] = 1;
  }
  return drawn;
}
