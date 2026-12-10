/**
 * Conditions on links, and the caption of a link.
 *
 * A link can say when it happens: `when: "total > 1000"`. In a pipeline this is the case in
 * which a stage sends data to a target ("writes to the archive when the order is large");
 * in a state machine it is the guard of a transition. The reader picks conditions in the
 * map key, like tags: the links with a chosen condition stay bright, with their ends, and
 * everything else is dimmed. So "who writes where in this case" is one click.
 */
import type { MapIndex } from "./tree";
import type { MapLink } from "./types";

/** One condition of a map: its text, and how many links carry it. */
export interface ConditionInfo {
  text: string;
  count: number;
}

/** The condition of a link, or "" when it has none. Numbers are read as text. */
export function conditionOf(link: { when?: unknown }): string {
  const { when } = link;
  if (typeof when === "number") return String(when);
  return typeof when === "string" ? when.trim() : "";
}

/** The conditions of a map, in the order they are first used, each with its count. */
export function conditionsOf(links: readonly MapLink[]): ConditionInfo[] {
  const counts = new Map<string, number>();
  for (const link of links) {
    const text = conditionOf(link);
    if (text !== "") counts.set(text, (counts.get(text) ?? 0) + 1);
  }
  return [...counts].map(([text, count]) => ({ text, count }));
}

/** What chosen conditions mark: the links that carry one of them, and the ends of those links. */
export interface ConditionMarks {
  nodes: number[];
  /** One flag per link of the map, 1 when it carries a chosen condition. Null when none does. */
  links: Uint8Array | null;
}

/** Finds the links whose condition is one of the chosen ones. */
export function marksOfConditions(
  index: MapIndex,
  links: readonly MapLink[],
  chosen: ReadonlySet<string>,
): ConditionMarks {
  const nodes = new Set<number>();
  let flags: Uint8Array | null = null;
  links.forEach((link, position) => {
    if (!chosen.has(conditionOf(link))) return;
    flags ??= new Uint8Array(links.length);
    flags[position] = 1;
    for (const end of [link.from, link.to]) {
      const ix = index.ixById.get(end);
      if (ix !== undefined) nodes.add(ix);
    }
  });
  return { nodes: [...nodes], links: flags };
}

/**
 * The caption of one link, as the map, the sequence view and the detail panel show it.
 *
 * A flow reads "label [condition]". A transition of a state machine reads
 * "event [condition] / action", the usual notation. Parts that are missing are left out;
 * a link with none of them shows its protocol, or nothing.
 */
export function linkCaption(link: MapLink): string {
  const head = link.label ?? link.event ?? "";
  const condition = conditionOf(link);
  const parts = [
    head,
    condition === "" ? "" : `[${condition}]`,
    link.action ? `/ ${link.action}` : "",
  ].filter((part) => part !== "");
  return parts.length > 0 ? parts.join(" ") : (link.protocol ?? "");
}
