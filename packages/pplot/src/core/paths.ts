/**
 * Paths through the lanes of a container.
 *
 * A container with lanes (stages of a pipeline, steps of a diagnosis, tiers of a system) can
 * be read as columns of names with lines between them: every item of one lane, and what it
 * leads to in the lanes after it. The question a reader has is "what can this lead to, and
 * what leads here": the paths through one item. This module gives the columns, the lines,
 * and the paths; `viewer/paths-view.ts` draws them.
 *
 * A column is a lane, in the order of the lanes. An item is a direct child of the container;
 * a link that ends inside a child counts for that child, as on the map while the child is
 * closed. A line joins two items of different lanes and stands for every link between them,
 * in either direction: in this picture a line is read from the left to the right, the way
 * the lanes follow each other. Links inside one lane are not drawn.
 */
import { lanesOf } from "./layout/lanes";
import type { LinkTable } from "./links";
import { type MapIndex, ROOT } from "./tree";

/** One name of the picture: a direct child of the container. */
export interface PathItem {
  node: number;
  /** The position of its lane among the columns. */
  column: number;
  /** Its position among the items of its column, from the top. */
  row: number;
}

/** One line of the picture, from an item to an item in a later column. */
export interface PathEdge {
  /** Positions of the two items in `PathsModel.items`. `from` is in the earlier column. */
  from: number;
  to: number;
  /** The links behind the line, as positions in the link table. */
  links: number[];
}

/** A container with lanes as columns of items with lines between them. */
export interface PathsModel {
  container: number;
  /** The names of the lanes, in order. "" is the lane of the children without one. */
  columns: string[];
  /** Every direct child, in the written order. */
  items: PathItem[];
  edges: PathEdge[];
  /** How many links join two items of the same lane. They are not drawn. */
  withinLane: number;
}

/**
 * The paths picture of a container, or null when the container has fewer than two lanes:
 * one column has nothing to lead to.
 */
export function lanePaths(index: MapIndex, links: LinkTable, container: number): PathsModel | null {
  const lanes = lanesOf(index, container);
  if (!lanes || lanes.names.length < 2) return null;
  const children = index.children[container]!;
  const rows = new Array<number>(lanes.names.length).fill(0);
  const itemOfNode = new Map<number, number>();
  const items: PathItem[] = children.map((node, position) => {
    const column = lanes.laneOfChild[position]!;
    itemOfNode.set(node, position);
    const row = rows[column]!;
    rows[column] = row + 1;
    return { node, column, row };
  });

  /** The item that a node belongs to: the direct child of the container around it. */
  const itemOf = (node: number): number | undefined => {
    let at = node;
    while (at !== ROOT && index.parent[at] !== container) at = index.parent[at]!;
    return at === ROOT ? undefined : itemOfNode.get(at);
  };

  const edges: PathEdge[] = [];
  const edgeOfPair = new Map<number, PathEdge>();
  let withinLane = 0;
  for (let i = 0; i < links.count; i++) {
    const a = itemOf(links.from[i]!);
    const b = itemOf(links.to[i]!);
    if (a === undefined || b === undefined || a === b) continue;
    const columnA = items[a]!.column;
    const columnB = items[b]!.column;
    if (columnA === columnB) {
      withinLane++;
      continue;
    }
    // A line goes from the earlier column to the later one, whichever way the link points.
    const [from, to] = columnA < columnB ? [a, b] : [b, a];
    const key = from * items.length + to;
    let edge = edgeOfPair.get(key);
    if (!edge) {
      edge = { from, to, links: [] };
      edgeOfPair.set(key, edge);
      edges.push(edge);
    }
    edge.links.push(i);
  }
  return { container, columns: lanes.names, items, edges, withinLane };
}

/**
 * The nearest container with a paths picture: the node itself, or the first container
 * around it that has at least two lanes. Null when there is none.
 */
export function pathsContainerOf(index: MapIndex, node: number): number | null {
  for (let at = node; at !== ROOT; at = index.parent[at]!) {
    const lanes = lanesOf(index, at);
    if (lanes && lanes.names.length >= 2) return at;
  }
  return null;
}

/** What lies on a path through one item: one flag per item and one per edge. */
export interface PathsThrough {
  items: Uint8Array;
  edges: Uint8Array;
}

/**
 * Everything on a path through an item: the item, what it leads to (and what that leads
 * to, and so on), what leads to it (and what leads to that), and the lines between them.
 * Items that share only a neighbour with it are not on its paths.
 */
export function pathsThrough(model: PathsModel, item: number): PathsThrough {
  const items = new Uint8Array(model.items.length);
  const edges = new Uint8Array(model.edges.length);
  if (item < 0 || item >= model.items.length) return { items, edges };
  items[item] = 1;
  /** Walks from the item in one direction and marks what it reaches. */
  const walk = (forward: boolean) => {
    const reached = new Uint8Array(model.items.length);
    reached[item] = 1;
    const pending = [item];
    while (pending.length > 0) {
      const at = pending.pop()!;
      model.edges.forEach((edge, position) => {
        const [near, far] = forward ? [edge.from, edge.to] : [edge.to, edge.from];
        if (near !== at) return;
        edges[position] = 1;
        if (reached[far]) return;
        reached[far] = 1;
        items[far] = 1;
        pending.push(far);
      });
    }
  };
  walk(true);
  walk(false);
  return { items, edges };
}
