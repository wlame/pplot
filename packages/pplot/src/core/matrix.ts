/**
 * The dependency matrix of a container: its children as rows and columns, and in each cell
 * the number of links from the row's child to the column's child.
 *
 * Arrows stop being readable when many children of one container are linked with many
 * others. A matrix has room for every pair, and it shows two things that arrows hide: which
 * children are tied closely together, and where the links run in a circle.
 *
 * A link counts for the children that hold its two ends, as on the map while the children
 * are closed. The rows are in the order of use: a child comes before the children it leads
 * to. In that order every link of a container without cycles lies above the diagonal, so a
 * cell below the diagonal is always part of a cycle. Children that lead to each other
 * (directly or through other children) form a group; the cells between the members of one
 * group are marked.
 */
import type { LinkTable } from "./links";
import { type MapIndex, ROOT } from "./tree";

/** A container as a matrix of the links between its direct children. */
export interface MatrixModel {
  container: number;
  /** The direct children, in the order of the rows and of the columns: users first. */
  items: number[];
  /**
   * The number of links from the item of a row to the item of a column, at the position
   * `row * items.length + column`. On the diagonal: the links inside the item.
   */
  counts: Uint32Array;
  /** The links behind every cell that has some, by the position of the cell. */
  links: Map<number, number[]>;
  /** 1 for a cell between two items that lead to each other: a part of a cycle. */
  cyclic: Uint8Array;
  /** Per item: its links to nodes outside the container, and the links from outside to it. */
  toOutside: Uint32Array;
  fromOutside: Uint32Array;
  /** How many links join two different items. */
  between: number;
  /** How many groups of items lead to each other. */
  cycles: number;
}

/**
 * For each item, the number of its group: items that lead to each other share a group.
 * The groups are numbered so that a group comes after every group that leads to it, and
 * among those that are free, the one with the earliest item comes first (Tarjan's
 * algorithm for the groups, then the order of use).
 */
export function groupsInOrderOfUse(size: number, leadsTo: (from: number, to: number) => boolean) {
  const group = new Int32Array(size).fill(-1);
  const members: number[][] = [];
  // Tarjan: one depth-first walk; an item closes a group when nothing below it reaches higher.
  const order = new Int32Array(size).fill(-1);
  const low = new Int32Array(size);
  const onStack = new Uint8Array(size);
  const stack: number[] = [];
  let next = 0;
  const visit = (item: number) => {
    order[item] = low[item] = next++;
    stack.push(item);
    onStack[item] = 1;
    for (let other = 0; other < size; other++) {
      if (other === item || !leadsTo(item, other)) continue;
      if (order[other] === -1) {
        visit(other);
        low[item] = Math.min(low[item]!, low[other]!);
      } else if (onStack[other] === 1) {
        low[item] = Math.min(low[item]!, order[other]!);
      }
    }
    if (low[item] !== order[item]) return;
    const found: number[] = [];
    let member: number;
    do {
      member = stack.pop()!;
      onStack[member] = 0;
      group[member] = members.length;
      found.push(member);
    } while (member !== item);
    members.push(found.sort((a, b) => a - b));
  };
  for (let item = 0; item < size; item++) if (order[item] === -1) visit(item);

  // The order of use: a group is free when every group that leads to it is placed.
  const waiting = new Int32Array(members.length);
  for (let from = 0; from < size; from++) {
    for (let to = 0; to < size; to++) {
      if (group[from] !== group[to] && leadsTo(from, to)) waiting[group[to]!]!++;
    }
  }
  const placed: number[] = [];
  const done = new Uint8Array(members.length);
  while (placed.length < members.length) {
    // The free group with the earliest item. The groups hold no cycle, so one is always free.
    let best = -1;
    for (let candidate = 0; candidate < members.length; candidate++) {
      if (done[candidate] === 1 || waiting[candidate] !== 0) continue;
      if (best === -1 || members[candidate]![0]! < members[best]![0]!) best = candidate;
    }
    done[best] = 1;
    placed.push(best);
    for (const from of members[best]!) {
      for (let to = 0; to < size; to++) {
        if (group[to] !== best && leadsTo(from, to)) waiting[group[to]!]!--;
      }
    }
  }
  return { group, members, placed };
}

/**
 * The matrix of a container, or null when it has fewer than two children or no link joins
 * two of them: there is nothing to compare.
 */
export function dependencyMatrix(
  index: MapIndex,
  links: LinkTable,
  container: number,
): MatrixModel | null {
  if (container === ROOT) return null;
  const children = index.children[container]!;
  const size = children.length;
  if (size < 2) return null;
  const positionOf = new Map<number, number>();
  children.forEach((node, position) => {
    positionOf.set(node, position);
  });
  /** The child of the container that holds a node, as a position, or undefined. */
  const childOf = (node: number): number | undefined => {
    let at = node;
    while (at !== ROOT && index.parent[at] !== container) at = index.parent[at]!;
    return at === ROOT ? undefined : positionOf.get(at);
  };

  // First in the written order of the children; the order of use comes from these counts.
  const written = new Uint32Array(size * size);
  const writtenLinks = new Map<number, number[]>();
  const leaving = new Uint32Array(size);
  const entering = new Uint32Array(size);
  let between = 0;
  for (let i = 0; i < links.count; i++) {
    const from = childOf(links.from[i]!);
    const to = childOf(links.to[i]!);
    if (from === undefined && to === undefined) continue;
    if (from === undefined) entering[to!]!++;
    else if (to === undefined) leaving[from]!++;
    else {
      const cell = from * size + to;
      written[cell]!++;
      const list = writtenLinks.get(cell);
      if (list) list.push(i);
      else writtenLinks.set(cell, [i]);
      if (from !== to) between++;
    }
  }
  if (between === 0) return null;

  const { group, members, placed } = groupsInOrderOfUse(
    size,
    (from, to) => written[from * size + to]! > 0,
  );
  // The place of every child among the rows.
  const order = placed.flatMap((position) => members[position]!);
  const rowOf = new Int32Array(size);
  order.forEach((child, row) => {
    rowOf[child] = row;
  });

  const counts = new Uint32Array(size * size);
  const cyclic = new Uint8Array(size * size);
  const cellLinks = new Map<number, number[]>();
  for (let from = 0; from < size; from++) {
    for (let to = 0; to < size; to++) {
      const count = written[from * size + to]!;
      if (count === 0) continue;
      const cell = rowOf[from]! * size + rowOf[to]!;
      counts[cell] = count;
      cellLinks.set(cell, writtenLinks.get(from * size + to)!);
      if (from !== to && group[from] === group[to]) cyclic[cell] = 1;
    }
  }
  return {
    container,
    items: order.map((child) => children[child]!),
    counts,
    links: cellLinks,
    cyclic,
    toOutside: Uint32Array.from(order, (child) => leaving[child]!),
    fromOutside: Uint32Array.from(order, (child) => entering[child]!),
    between,
    cycles: members.filter((group) => group.length > 1).length,
  };
}

/**
 * The nearest container with a matrix: the node itself, or the first container around it
 * whose children are linked with each other. Null when there is none.
 */
export function matrixContainerOf(index: MapIndex, links: LinkTable, node: number): number | null {
  for (let at = node; at !== ROOT; at = index.parent[at]!) {
    if (dependencyMatrix(index, links, at)) return at;
  }
  return null;
}
