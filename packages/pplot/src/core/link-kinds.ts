/**
 * How the arrows of a link kind look: the line and the head.
 *
 * A map can give each link kind a style in its `linkKinds` table, for example dashed arrows
 * for messages (`publishes: { line: dashed, head: open }`). Without a style, an arrow is a
 * solid line with a filled head, except a single link with `async: true`: it is dashed with
 * an open head, the usual mark of a call whose caller does not wait.
 */
import type { LinkKindDef, MapLink } from "./types";

/** The line of an arrow. */
export type LineStyle = "solid" | "dashed" | "dotted";
/** The head of an arrow: a filled triangle, two open strokes, or none. */
export type HeadStyle = "filled" | "open" | "none";

/** The look of one arrow. */
export interface LinkStyle {
  line: LineStyle;
  head: HeadStyle;
}

export const LINE_STYLES: ReadonlySet<string> = new Set<LineStyle>(["solid", "dashed", "dotted"]);
export const HEAD_STYLES: ReadonlySet<string> = new Set<HeadStyle>(["filled", "open", "none"]);

/** The look of an arrow without a style of its kind. */
export const DEFAULT_LINK_STYLE: Readonly<LinkStyle> = Object.freeze({
  line: "solid",
  head: "filled",
});
/** The look of a single link whose caller does not wait (`async: true`). */
export const ASYNC_LINK_STYLE: Readonly<LinkStyle> = Object.freeze({
  line: "dashed",
  head: "open",
});

/**
 * Reads the `linkKinds` table of a map. Map data is untrusted: a value that is not a known
 * line or head is reported and the default is used for it.
 *
 * @returns The style of every kind in the table, and one message per problem.
 */
export function readLinkKinds(written: unknown): {
  styles: Map<string, LinkStyle>;
  problems: string[];
} {
  const styles = new Map<string, LinkStyle>();
  const problems: string[] = [];
  if (written === undefined || written === null) return { styles, problems };
  if (typeof written !== "object" || Array.isArray(written)) {
    problems.push('"linkKinds" must be a mapping of link kinds to styles. It is ignored.');
    return { styles, problems };
  }
  // `Object.entries` lists only own keys, so a kind named "__proto__" is an ordinary name.
  for (const [kind, def] of Object.entries(written as Record<string, unknown>)) {
    if (typeof def !== "object" || def === null || Array.isArray(def)) {
      problems.push(`The style of the link kind "${kind}" must be a mapping. It is ignored.`);
      continue;
    }
    const { line, head } = def as LinkKindDef & Record<string, unknown>;
    const style: LinkStyle = { ...DEFAULT_LINK_STYLE };
    if (line !== undefined) {
      if (typeof line === "string" && LINE_STYLES.has(line)) style.line = line as LineStyle;
      else problems.push(`The link kind "${kind}" has the unknown line ${JSON.stringify(line)}.`);
    }
    if (head !== undefined) {
      if (typeof head === "string" && HEAD_STYLES.has(head)) style.head = head as HeadStyle;
      else problems.push(`The link kind "${kind}" has the unknown head ${JSON.stringify(head)}.`);
    }
    styles.set(kind, style);
  }
  return { styles, problems };
}

/**
 * The look of an arrow.
 *
 * @param kind The link kind of the arrow, or null when its links have different kinds.
 * @param single The arrow's link when it stands for exactly one link.
 */
export function linkStyleOf(
  styles: ReadonlyMap<string, LinkStyle>,
  kind: string | null,
  single: MapLink | undefined,
): LinkStyle {
  const own = kind === null ? undefined : styles.get(kind);
  if (own) return own;
  return single?.async === true ? ASYNC_LINK_STYLE : DEFAULT_LINK_STYLE;
}
