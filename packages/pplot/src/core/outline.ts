/**
 * The outline: the whole tree of a map as an indented list, with folds.
 *
 * The map shows the tree by zooming. The outline shows all of it at once, as rows: a row per
 * node whose parents are all unfolded. A reader folds and unfolds containers, and sees for
 * each row how many links come into it and go out of it. For one row in focus, the outline
 * draws arcs to the rows it is linked with. A link to a node inside a folded container goes
 * to the row of that container: the container stands in for what it holds, as a closed
 * container does on the map.
 */
import type { LinkTable } from "./links";
import { lowestCommonAncestor, type MapIndex, ROOT } from "./tree";

/** One row of the outline. */
export interface OutlineRow {
  node: number;
  /** 0 for a top-level node. */
  depth: number;
  hasChildren: boolean;
  /** True when its children are shown below it. */
  expanded: boolean;
}

/**
 * The rows of the outline, in the order of the tree: each node, then its children when it
 * is expanded. With `keep`, only the nodes in it are shown, and each of them shows its kept
 * children: this is how a filter by name shows the matches with the path to them.
 *
 * @param limit At most this many rows. A larger tree is cut, and `truncated` says so.
 */
export function outlineRows(
  index: MapIndex,
  expanded: ReadonlySet<number>,
  keep: ReadonlySet<number> | null = null,
  limit = Number.POSITIVE_INFINITY,
): { rows: OutlineRow[]; truncated: boolean } {
  const rows: OutlineRow[] = [];
  let truncated = false;
  const visit = (nodes: readonly number[]) => {
    for (const node of nodes) {
      if (keep && !keep.has(node)) continue;
      if (rows.length >= limit) {
        truncated = true;
        return;
      }
      const children = index.children[node]!;
      const open = keep ? children.some((child) => keep.has(child)) : expanded.has(node);
      rows.push({
        node,
        depth: index.depth[node]!,
        hasChildren: children.length > 0,
        expanded: open && children.length > 0,
      });
      if (open) visit(children);
    }
  };
  visit(index.topLevel);
  return { rows, truncated };
}

/** The nodes to keep for a filter: the matches, and every ancestor of a match. */
export function withAncestors(index: MapIndex, matches: Iterable<number>): Set<number> {
  const keep = new Set<number>();
  for (const match of matches) {
    for (let at = match; at !== ROOT && !keep.has(at); at = index.parent[at]!) keep.add(at);
  }
  return keep;
}

/**
 * For every node, how many links cross its border: `incoming` come from outside into it
 * (or into a node inside it), `outgoing` go from it to outside. A link between two nodes
 * inside the same container does not cross that container's border. Build once per map.
 */
export function crossingCounts(
  index: MapIndex,
  links: LinkTable,
): { incoming: Int32Array; outgoing: Int32Array } {
  const n = index.nodes.length;
  const incoming = new Int32Array(n);
  const outgoing = new Int32Array(n);
  for (let i = 0; i < links.count; i++) {
    const from = links.from[i]!;
    const to = links.to[i]!;
    if (from === to) continue;
    // Every node from an end up to (not including) the common ancestor is crossed.
    const common = lowestCommonAncestor(index, from, to);
    for (let at = from; at !== common && at !== ROOT; at = index.parent[at]!) {
      outgoing[at] = outgoing[at]! + 1;
    }
    for (let at = to; at !== common && at !== ROOT; at = index.parent[at]!) {
      incoming[at] = incoming[at]! + 1;
    }
  }
  return { incoming, outgoing };
}

/** The arc from the row in focus to one other row: how many links go each way. */
export interface RowLink {
  /** The node of the other row. */
  row: number;
  outgoing: number;
  incoming: number;
}

/**
 * The arcs of the row in focus: every link with one end in the focus (or inside it) and the
 * other end outside, joined to the row that shows the other end. That row is the end
 * itself, or its nearest ancestor that is a row (a folded container). Rows in the order of
 * the outline.
 *
 * @param rows The nodes that are rows now.
 */
export function rowLinks(
  index: MapIndex,
  links: LinkTable,
  focus: number,
  rows: readonly number[],
): RowLink[] {
  const shown = new Set(rows);
  const order = new Map(rows.map((node, position) => [node, position] as const));
  const inFocus = (node: number) => {
    for (let at = node; at !== ROOT; at = index.parent[at]!) if (at === focus) return true;
    return false;
  };
  /** The row that shows a node: the node, or its nearest ancestor that is a row. */
  const rowOf = (node: number): number | null => {
    for (let at = node; at !== ROOT; at = index.parent[at]!) if (shown.has(at)) return at;
    return null;
  };
  const byRow = new Map<number, RowLink>();
  for (let i = 0; i < links.count; i++) {
    const fromInside = inFocus(links.from[i]!);
    const toInside = inFocus(links.to[i]!);
    if (fromInside === toInside) continue;
    const row = rowOf(fromInside ? links.to[i]! : links.from[i]!);
    if (row === null || row === focus) continue;
    let entry = byRow.get(row);
    if (!entry) {
      entry = { row, outgoing: 0, incoming: 0 };
      byRow.set(row, entry);
    }
    if (fromInside) entry.outgoing++;
    else entry.incoming++;
  }
  return [...byRow.values()].sort((a, b) => order.get(a.row)! - order.get(b.row)!);
}
