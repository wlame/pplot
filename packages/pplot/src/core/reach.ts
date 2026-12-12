/**
 * The reach of a node: what it leads to and what leads to it, through any number of links.
 *
 * A map with many links cannot show all of them at once and stay readable. A reader mostly
 * has one of two questions: "what does a change here touch" and "how does this get to
 * that". This module answers both from the link table. The answer is a set of nodes and a
 * set of links, which the viewer shows with the same marks as a scenario: they stay bright
 * and everything else is dimmed.
 *
 * The rule for containers: an end of a link counts for the node it names and for everything
 * inside that node. A link to a service leads to every part of the service, so the walk
 * goes on from all of them. Seen from the other side, what leads to a part is every link to
 * the part and every link to a container around it. The links of the other parts of that
 * container are not followed: they say nothing about this part.
 */
import { isAncestorOrSelf, type LinkMarks, type LinkTable } from "./links";
import { type MapIndex, ROOT } from "./tree";
import type { NodeId } from "./types";

/** Which way a reach follows the links, in the order of the menu. */
export const REACH_DIRECTIONS = ["both", "downstream", "upstream"] as const;
export type ReachDirection = (typeof REACH_DIRECTIONS)[number];

/** The texts of the directions in the menu. */
export const REACH_DIRECTION_LABELS: Record<ReachDirection, string> = {
  both: "Both ways",
  downstream: "What it leads to",
  upstream: "What leads to it",
};

/** True when the value is one of the directions. */
export function isReachDirection(value: unknown): value is ReachDirection {
  return typeof value === "string" && (REACH_DIRECTIONS as readonly string[]).includes(value);
}

/** The largest distance that can be asked for. A larger one is as good as "any distance". */
export const MAX_REACH_DEPTH = 9;

/** A whole number of links from 0 ("any distance") to `MAX_REACH_DEPTH`, from any value. */
export function reachDepth(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 1) return 0;
  return Math.min(MAX_REACH_DEPTH, Math.floor(value));
}

/** A question in its checked form, with node ids: what a saved view and a perspective hold. */
export interface ReachSpec {
  node: NodeId;
  direction: ReachDirection;
  /** The largest number of links from the node, or 0 for any number. */
  depth: number;
  /** The node at the other end of a path, or null for a plain reach. */
  to: NodeId | null;
}

/**
 * Reads a written question (`{ node, direction, depth, to }`) into its checked form.
 *
 * @returns The question, or null with the reason when it cannot be used. Both are null
 *          when nothing is written.
 */
export function readReach(
  written: unknown,
  hasNode: (id: string) => boolean,
): { reach: ReachSpec | null; problem: string | null } {
  if (written === undefined || written === null) return { reach: null, problem: null };
  const fail = (problem: string) => ({ reach: null, problem });
  if (typeof written !== "object" || Array.isArray(written)) {
    return fail('"reach" must be written as { node: <id> }.');
  }
  const def = written as { node?: unknown; direction?: unknown; depth?: unknown; to?: unknown };
  if (typeof def.node !== "string" || !hasNode(def.node)) {
    return fail('"reach" names a node that does not exist.');
  }
  if (def.to !== undefined && def.to !== null && (typeof def.to !== "string" || !hasNode(def.to))) {
    return fail('"reach" names a second node ("to") that does not exist.');
  }
  if (def.direction !== undefined && def.direction !== null && !isReachDirection(def.direction)) {
    return fail(`"direction" of "reach" must be one of: ${REACH_DIRECTIONS.join(", ")}.`);
  }
  return {
    reach: {
      node: def.node,
      direction: isReachDirection(def.direction) ? def.direction : "both",
      depth: reachDepth(def.depth),
      to: typeof def.to === "string" ? def.to : null,
    },
    problem: null,
  };
}

/** The question: one node, and either a way to walk from it or a node to get to. */
export interface ReachQuery {
  node: number;
  direction: ReachDirection;
  /** The largest number of links from the node, or 0 for any number. */
  depth: number;
  /** With a second node, the question is the path between the two; direction and depth are not used. */
  to: number | null;
}

/** The answer: what to keep bright. */
export interface ReachAnswer {
  /** The node of the question first, then every link end on the way, each once. */
  nodes: number[];
  /** One flag per link of the table: 1 for a link of the answer. */
  links: Uint8Array;
  /** How many links the answer has. */
  linkCount: number;
  /** For a path: its links in order, as positions in the table. Null for a plain reach. */
  order: number[] | null;
  /** For a path: true when it runs from the second node to the first. */
  reversed: boolean;
  /** For a path: false when the two nodes have no path in either direction. */
  found: boolean;
}

/** The table positions of the links that have each node as the given end. */
function linksAt(nodeCount: number, links: LinkTable, ends: Int32Array): number[][] {
  const result: number[][] = Array.from({ length: nodeCount }, () => []);
  for (let i = 0; i < links.count; i++) result[ends[i]!]!.push(i);
  return result;
}

/** What a walk along the links found. */
interface Walk {
  /** The link ends that the walk reached, in the order it reached them. */
  reached: number[];
  /** For each node: the link through which the walk first came to it, or -1. */
  via: Int32Array;
  /** The last link of the shortest way to the goal, or -1 when there is no goal or no way. */
  last: number;
}

/**
 * Walks from a node along the links, from their start to their end, breadth first, so
 * that every node is reached by the fewest links.
 *
 * @param flags Receives 1 for every link the walk uses.
 * @param goal  Optional: the walk stops at the first link that ends at this node, inside
 *              it, or at a container around it.
 */
function walkDown(
  index: MapIndex,
  links: LinkTable,
  start: number,
  depth: number,
  flags: Uint8Array,
  goal: number | null = null,
): Walk {
  const count = index.nodes.length;
  const leaving = linksAt(count, links, links.from);
  // The number of links to each node that the walk stands on, or -1.
  const distance = new Int32Array(count).fill(-1);
  const via = new Int32Array(count).fill(-1);
  const queue: number[] = [];
  /** The walk now stands on the node and on everything inside it. */
  const cover = (top: number, steps: number, link: number) => {
    const pending = [top];
    while (pending.length > 0) {
      const node = pending.pop()!;
      // A covered node has its whole content covered already, by no more links.
      if (distance[node] !== -1) continue;
      distance[node] = steps;
      via[node] = link;
      queue.push(node);
      for (const child of index.children[node]!) pending.push(child);
    }
  };
  cover(start, 0, -1);
  const reached: number[] = [];
  for (let head = 0; head < queue.length; head++) {
    const node = queue[head]!;
    const steps = distance[node]!;
    if (depth > 0 && steps >= depth) continue;
    for (const link of leaving[node]!) {
      flags[link] = 1;
      const far = links.to[link]!;
      if (distance[far] !== -1) continue;
      reached.push(far);
      cover(far, steps + 1, link);
      if (
        goal !== null &&
        (isAncestorOrSelf(index, far, goal) || isAncestorOrSelf(index, goal, far))
      ) {
        return { reached, via, last: link };
      }
    }
  }
  return { reached, via, last: -1 };
}

/**
 * Walks from a node against the links: finds the starts of the links that lead to it. It
 * is the mirror of `walkDown`, so a node is found here exactly when `walkDown` from that
 * node comes to the start node: a link leads to a node when it ends at the node or at a
 * container around it. For the start node, a link into one of its parts counts as well.
 *
 * @returns The link starts that the walk reached, in the order it reached them.
 */
function walkUp(
  index: MapIndex,
  links: LinkTable,
  start: number,
  depth: number,
  flags: Uint8Array,
): number[] {
  const count = index.nodes.length;
  const arriving = linksAt(count, links, links.to);
  const distance = new Int32Array(count).fill(-1);
  // 1 for a node whose arriving links are used. Its containers are then used as well.
  const used = new Uint8Array(count);
  const queue: number[] = [];
  const stand = (node: number, steps: number) => {
    if (distance[node] !== -1) return;
    distance[node] = steps;
    queue.push(node);
  };
  const inside = [start];
  while (inside.length > 0) {
    const node = inside.pop()!;
    stand(node, 0);
    for (const child of index.children[node]!) inside.push(child);
  }
  const reached: number[] = [];
  for (let head = 0; head < queue.length; head++) {
    const node = queue[head]!;
    const steps = distance[node]!;
    if (depth > 0 && steps >= depth) continue;
    for (let at = node; at !== ROOT && used[at] === 0; at = index.parent[at]!) {
      used[at] = 1;
      for (const link of arriving[at]!) {
        flags[link] = 1;
        const near = links.from[link]!;
        if (distance[near] !== -1) continue;
        reached.push(near);
        stand(near, steps + 1);
      }
    }
  }
  return reached;
}

/**
 * The links of the shortest path from one node to another, in order, or null when the
 * links do not lead from the first to the second. Two nodes of which one contains the
 * other have no path.
 */
export function pathBetween(
  index: MapIndex,
  links: LinkTable,
  from: number,
  to: number,
): number[] | null {
  if (isAncestorOrSelf(index, from, to) || isAncestorOrSelf(index, to, from)) return null;
  const found = walkDown(index, links, from, 0, new Uint8Array(links.count), to);
  if (found.last === -1) return null;
  const path: number[] = [];
  // From the last link back: each link starts at a node that the walk came to by another.
  for (let link = found.last; link !== -1; link = found.via[links.from[link]!]!) path.push(link);
  return path.reverse();
}

/** The answer to a question about a path. */
function answerPath(index: MapIndex, links: LinkTable, node: number, to: number): ReachAnswer {
  const flags = new Uint8Array(links.count);
  const direct = pathBetween(index, links, node, to);
  const order = direct ?? pathBetween(index, links, to, node);
  if (!order) {
    return {
      nodes: [node, to],
      links: flags,
      linkCount: 0,
      order: null,
      reversed: false,
      found: false,
    };
  }
  const nodes = new Set<number>([node]);
  for (const link of order) {
    flags[link] = 1;
    nodes.add(links.from[link]!);
    nodes.add(links.to[link]!);
  }
  nodes.add(to);
  return {
    nodes: [...nodes],
    links: flags,
    linkCount: order.length,
    order,
    reversed: direct === null,
    found: true,
  };
}

/**
 * Answers a question. Without a second node: the node, everything its links lead to, and
 * everything whose links lead to it, as the direction and the distance allow. Items that
 * share only a neighbour with the node are not part of the answer.
 */
export function answerReach(index: MapIndex, links: LinkTable, query: ReachQuery): ReachAnswer {
  if (query.to !== null) return answerPath(index, links, query.node, query.to);
  const flags = new Uint8Array(links.count);
  const nodes = new Set<number>([query.node]);
  const depth = reachDepth(query.depth);
  if (query.direction !== "upstream") {
    for (const node of walkDown(index, links, query.node, depth, flags).reached) nodes.add(node);
  }
  if (query.direction !== "downstream") {
    for (const node of walkUp(index, links, query.node, depth, flags)) nodes.add(node);
  }
  let linkCount = 0;
  for (let i = 0; i < flags.length; i++) linkCount += flags[i]!;
  return { nodes: [...nodes], links: flags, linkCount, order: null, reversed: false, found: true };
}

/**
 * The answer as marks for the arrows: one flag per link of the map's own list, and for a
 * path the number of each link along it.
 *
 * @param sourceCount The length of the map's `links` list.
 */
export function marksOfReach(
  links: LinkTable,
  sourceCount: number,
  answer: ReachAnswer,
): LinkMarks {
  const flags = new Uint8Array(sourceCount);
  const steps = new Float64Array(sourceCount);
  for (let i = 0; i < links.count; i++) {
    if (answer.links[i] === 1) flags[links.original[i]!] = 1;
  }
  answer.order?.forEach((link, position) => {
    steps[links.original[link]!] = position + 1;
  });
  return { flags, steps };
}
