/**
 * The tree layout: a hierarchy written as links, drawn as a tree.
 *
 * Some hierarchies are links between siblings rather than containment: who reports to whom,
 * which class extends which, which decision leads to which. `layout: { strategy: tree }`
 * puts each child below its parent, with every parent centred over its own children, and
 * several roots side by side. The arrows then are the branches of the tree.
 *
 * A link from A to B makes A the parent of B. With `direction: up`, the links point from the
 * child to the parent instead ("extends", "reports to"), and the parent is still drawn on
 * top. With `direction: right`, the tree grows from the left to the right. A node keeps its
 * first parent; a link that would close a loop is not a branch.
 */
import { DEFAULT_CONFIG } from "../config";
import { scaleForWeight } from "./grid";
import type { LayoutRequest } from "./strategy";

/** Space between the levels of the tree, as a share of the largest card along the depth. */
const LEVEL_GAP_SHARE = 0.6;

/** The parent of each child (its position), or -1 for a root. */
export function treeParents(
  count: number,
  links: ReadonlyArray<{ from: number; to: number }>,
  upward: boolean,
): number[] {
  const parent = new Array<number>(count).fill(-1);
  const isAncestor = (node: number, of: number) => {
    for (let at = of; at !== -1; at = parent[at]!) if (at === node) return true;
    return false;
  };
  for (const link of links) {
    const [up, down] = upward ? [link.to, link.from] : [link.from, link.to];
    if (up === down || parent[down] !== -1) continue;
    // A branch must not make a node its own ancestor.
    if (isAncestor(down, up)) continue;
    parent[down] = up;
  }
  return parent;
}

/** Arranges the children as a tree. See the module comment. */
export function treeLayout(request: LayoutRequest): Float64Array {
  const { children, links, hints } = request;
  const settings = request.settings ?? DEFAULT_CONFIG.layout;
  const count = children.length;
  const out = new Float64Array(count * 4);
  if (count === 0) return out;
  const across = hints.direction === "right"; // the tree grows to the right
  const parent = treeParents(count, links, hints.direction === "up");
  const kids: number[][] = Array.from({ length: count }, () => []);
  const roots: number[] = [];
  // Children keep the order in which they were written.
  for (let i = 0; i < count; i++) {
    if (parent[i] === -1) roots.push(i);
    else kids[parent[i]!]!.push(i);
  }

  // Card sizes: `breadth` lies along a level, `length` along the depth.
  const width = children.map((child) => scaleForWeight(child.weight) * child.ratio);
  const height = children.map((child) => scaleForWeight(child.weight));
  const breadth = across ? height : width;
  const length = across ? width : height;
  const gap = Math.max(...height) * settings.cardGap;

  // The depth of every node, and the room of every level along the depth.
  const depth = new Array<number>(count).fill(0);
  const levelLength: number[] = [];
  const order: number[] = [];
  const queue = [...roots];
  while (queue.length > 0) {
    const node = queue.shift()!;
    order.push(node);
    levelLength[depth[node]!] = Math.max(levelLength[depth[node]!] ?? 0, length[node]!);
    for (const kid of kids[node]!) {
      depth[kid] = depth[node]! + 1;
      queue.push(kid);
    }
  }
  const levelGap = Math.max(...length) * LEVEL_GAP_SHARE;
  const levelStart: number[] = [];
  let at = 0;
  for (const room of levelLength) {
    levelStart.push(at);
    at += room + levelGap;
  }

  // The breadth a subtree needs: its own card, or its children side by side.
  const span = new Array<number>(count).fill(0);
  for (let i = order.length - 1; i >= 0; i--) {
    const node = order[i]!;
    const own = kids[node]!;
    const sum =
      own.reduce((total, kid) => total + span[kid]!, 0) + gap * Math.max(0, own.length - 1);
    span[node] = Math.max(breadth[node]!, sum);
  }

  // Place each subtree in its slot: the node centred, its children side by side below it.
  const place = (node: number, start: number) => {
    const middle = start + span[node]! / 2;
    const offset = middle - breadth[node]! / 2;
    // Within its level, a card is centred along the depth.
    const along = levelStart[depth[node]!]! + (levelLength[depth[node]!]! - length[node]!) / 2;
    const base = node * 4;
    out[base] = across ? along : offset;
    out[base + 1] = across ? offset : along;
    out[base + 2] = width[node]!;
    out[base + 3] = height[node]!;
    const own = kids[node]!;
    const childrenSpan =
      own.reduce((total, kid) => total + span[kid]!, 0) + gap * Math.max(0, own.length - 1);
    let next = middle - childrenSpan / 2;
    for (const kid of own) {
      place(kid, next);
      next += span[kid]! + gap;
    }
  };
  let start = 0;
  for (const root of roots) {
    place(root, start);
    start += span[root]! + gap * 2;
  }
  return out;
}
