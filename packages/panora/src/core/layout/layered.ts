/**
 * The layered strategy: children are placed in layers that follow the direction of their
 * links, so that most arrows point the same way and few of them cross.
 *
 * It is a small version of the classic "Sugiyama" method, in four steps:
 *   1. break cycles, so that every link has a direction "forward";
 *   2. give each child a layer: one more than the deepest child that links to it;
 *   3. order the children inside each layer to reduce crossings;
 *   4. turn layers and positions into rectangles, splitting layers that are too long and
 *      choosing the flow direction so that the picture fits the space.
 *
 * Every tie is broken by declared order, so the result is deterministic.
 */
import { scaleForWeight } from "./grid";
import type { LayoutRequest, LayoutStrategy } from "./strategy";

/** Space between layers and between cards in a layer, as shares of the cell size. */
const LAYER_GAP_FRACTION = 0.55;
const CARD_GAP_FRACTION = 0.3;
/**
 * How much better (on the logarithmic misfit scale) an arrangement must fit the space before
 * a layer is split into several columns, or before the flow is turned by 90 degrees.
 */
const SPLIT_GAIN = 0.1;
const TURN_GAIN = 0.3;
/** How many times the ordering sweeps down and up the layers. */
const ORDERING_SWEEPS = 6;

/** Step 1 and 2: a layer per child. Links that would close a cycle are ignored for layering. */
function assignLayers(count: number, outgoing: number[][]): Int32Array {
  // A depth-first walk in declared order. A link to a child that is still "open" on the
  // current path closes a cycle; such a link is skipped.
  const state = new Uint8Array(count); // 0 new, 1 on the current path, 2 finished
  const order: number[] = []; // children in reverse finishing order = a valid forward order
  const forward: number[][] = Array.from({ length: count }, () => []);
  for (let start = 0; start < count; start++) {
    if (state[start] !== 0) continue;
    // An explicit stack of [child, next outgoing position] replaces recursion.
    const stack: Array<[number, number]> = [[start, 0]];
    state[start] = 1;
    while (stack.length > 0) {
      const top = stack[stack.length - 1]!;
      const [node, position] = top;
      const targets = outgoing[node]!;
      if (position < targets.length) {
        top[1] = position + 1;
        const target = targets[position]!;
        if (state[target] === 1) continue; // closes a cycle: ignore for layering
        forward[node]!.push(target);
        if (state[target] === 0) {
          state[target] = 1;
          stack.push([target, 0]);
        }
      } else {
        state[node] = 2;
        order.push(node);
        stack.pop();
      }
    }
  }
  const layer = new Int32Array(count);
  for (let i = order.length - 1; i >= 0; i--) {
    const node = order[i]!;
    for (const target of forward[node]!) layer[target] = Math.max(layer[target]!, layer[node]! + 1);
  }
  return layer;
}

/** Step 3: order inside each layer by the average position of linked neighbours. */
function orderLayers(layers: number[][], neighbours: number[][], count: number): void {
  const position = new Float64Array(count);
  const place = () => {
    for (const members of layers)
      members.forEach((node, i) => {
        position[node] = i;
      });
  };
  place();
  const sortLayer = (members: number[], otherLayerOf: (node: number) => boolean) => {
    const key = new Map<number, number>();
    members.forEach((node, i) => {
      let sum = 0;
      let used = 0;
      for (const other of neighbours[node]!) {
        if (!otherLayerOf(other)) continue;
        sum += position[other]!;
        used++;
      }
      // A child without neighbours on that side keeps its current place.
      key.set(node, used > 0 ? sum / used : i);
    });
    // Equal keys keep declared order (smaller child number first).
    members.sort((a, b) => key.get(a)! - key.get(b)! || a - b);
    members.forEach((node, i) => {
      position[node] = i;
    });
  };
  const layerOf = new Int32Array(count);
  layers.forEach((members, l) => {
    for (const node of members) layerOf[node] = l;
  });
  for (let sweep = 0; sweep < ORDERING_SWEEPS; sweep++) {
    if (sweep % 2 === 0) {
      for (let l = 1; l < layers.length; l++) sortLayer(layers[l]!, (o) => layerOf[o] === l - 1);
    } else {
      for (let l = layers.length - 2; l >= 0; l--)
        sortLayer(layers[l]!, (o) => layerOf[o] === l + 1);
    }
  }
}

/** Lays children out in layers along their links. Falls back to one layer when there are no links. */
export const layeredLayout: LayoutStrategy = (request: LayoutRequest): Float64Array => {
  const { children, links, hints, targetRatio } = request;
  const count = children.length;
  const rects = new Float64Array(count * 4);
  if (count === 0) return rects;

  const outgoing: number[][] = Array.from({ length: count }, () => []);
  const neighbours: number[][] = Array.from({ length: count }, () => []);
  const linked = new Uint8Array(count);
  for (const link of links) {
    if (link.from === link.to || !(link.from in outgoing) || !(link.to in outgoing)) continue;
    outgoing[link.from]!.push(link.to);
    neighbours[link.from]!.push(link.to);
    neighbours[link.to]!.push(link.from);
    linked[link.from] = 1;
    linked[link.to] = 1;
  }
  for (const targets of outgoing) targets.sort((a, b) => a - b);

  const layerOf = assignLayers(count, outgoing);
  const layers: number[][] = [];
  const unlinked: number[] = [];
  for (let node = 0; node < count; node++) {
    if (!linked[node]) {
      unlinked.push(node);
      continue;
    }
    const l = layerOf[node]!;
    while (layers.length <= l) layers.push([]);
    layers[l]!.push(node);
  }
  // Children without links have no natural layer. They fill extra layers at the end, each as
  // long as the longest linked layer, so they do not stretch the picture in one direction.
  const longest = Math.max(1, ...layers.map((members) => members.length));
  const perExtraLayer = Math.max(longest, Math.ceil(Math.sqrt(unlinked.length)));
  for (let i = 0; i < unlinked.length; i += perExtraLayer) {
    layers.push(unlinked.slice(i, i + perExtraLayer));
  }
  orderLayers(layers, neighbours, count);

  // Step 4. The cell is as large as the largest card.
  let cellWidth = 0;
  let cellHeight = 0;
  for (const child of children) {
    const scale = scaleForWeight(child.weight);
    cellWidth = Math.max(cellWidth, child.ratio * scale);
    cellHeight = Math.max(cellHeight, scale);
  }

  /** Step sizes along the flow and across it, for a direction. */
  const steps = (flowRight: boolean) => ({
    along: flowRight
      ? cellWidth * (1 + LAYER_GAP_FRACTION)
      : cellHeight * (1 + LAYER_GAP_FRACTION * 1.6),
    across: flowRight
      ? cellHeight * (1 + CARD_GAP_FRACTION)
      : cellWidth * (1 + CARD_GAP_FRACTION * 0.6),
  });

  /**
   * How far the picture's shape is from the target shape, for a direction and a largest
   * allowed layer length. 0 is a perfect fit; the scale is logarithmic.
   */
  const misfit = (flowRight: boolean, cap: number): number => {
    const { along, across } = steps(flowRight);
    let columns = 0;
    let longest = 0;
    for (const members of layers) {
      const pieces = Math.ceil(members.length / cap);
      columns += pieces;
      longest = Math.max(longest, Math.ceil(members.length / pieces));
    }
    const alongSize = (columns - 1) * along + (flowRight ? cellWidth : cellHeight);
    const acrossSize = (longest - 1) * across + (flowRight ? cellHeight : cellWidth);
    const ratio = flowRight ? alongSize / acrossSize : acrossSize / alongSize;
    return Math.abs(Math.log(ratio / targetRatio));
  };

  // Choose the direction and the layer length. The plain arrangement (the default direction,
  // layers not split) is kept unless another one fits the space clearly better: splitting a
  // layer and turning the flow both make the picture a little harder to read.
  const tallest = Math.max(...layers.map((members) => members.length));
  const defaultRight = hints.direction ? hints.direction === "right" : targetRatio >= 1;
  const directions = hints.direction ? [defaultRight] : [defaultRight, !defaultRight];
  let flowRight = defaultRight;
  let cap = tallest;
  let best = misfit(flowRight, cap);
  for (const candidate of directions) {
    for (let length = tallest; length >= 1; length--) {
      const needed = candidate === defaultRight ? SPLIT_GAIN : TURN_GAIN;
      const score = misfit(candidate, length);
      if (score < best - needed) {
        best = score;
        flowRight = candidate;
        cap = length;
      }
    }
  }

  // Split layers that are longer than the chosen length into equal pieces, side by side.
  const columns: number[][] = [];
  for (const members of layers) {
    const pieces = Math.ceil(members.length / cap);
    const size = Math.ceil(members.length / pieces);
    for (let i = 0; i < members.length; i += size) columns.push(members.slice(i, i + size));
  }

  const { along: alongStep, across: acrossStep } = steps(flowRight);
  const longestColumn = Math.max(...columns.map((members) => members.length));
  columns.forEach((members, l) => {
    // Shorter columns are centred against the longest one.
    const offset = ((longestColumn - members.length) * acrossStep) / 2;
    members.forEach((node, i) => {
      const child = children[node]!;
      const scale = scaleForWeight(child.weight);
      const width = child.ratio * scale;
      const height = scale;
      const along = l * alongStep;
      const across = offset + i * acrossStep;
      const cellX = flowRight ? along : across;
      const cellY = flowRight ? across : along;
      rects[node * 4] = cellX + (cellWidth - width) / 2;
      rects[node * 4 + 1] = cellY + (cellHeight - height) / 2;
      rects[node * 4 + 2] = width;
      rects[node * 4 + 3] = height;
    });
  });
  return rects;
};
