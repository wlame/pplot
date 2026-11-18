/**
 * The layered strategy: children are placed in layers that follow the direction of their
 * links, so that most arrows point the same way and few of them cross.
 *
 * It is a small version of the classic "Sugiyama" method, in four steps:
 *   1. break cycles, so that every link has a direction "forward";
 *   2. give each child a layer: one more than the deepest child that links to it;
 *   3. order the children inside each layer to reduce crossings;
 *   4. turn layers and positions into rectangles. Several arrangements are tried: both flow
 *      directions, layers split into shorter pieces, and a long flow wrapped into bands.
 *      The one whose shape fits the space best is kept.
 *
 * Every tie is broken by declared order, so the result is deterministic.
 */
import { scaleForWeight } from "./grid";
import type { LayoutRequest, LayoutStrategy } from "./strategy";

/** Space between layers and between cards in a layer, as shares of the cell size. */
const CARD_GAP_FRACTION = 0.16;
/**
 * The space between two layers depends on how many arrows run through it: a quiet gap is
 * narrow, a busy one is wide enough for its arrows to run side by side. All three values
 * are shares of the largest card's size along the flow.
 */
const LAYER_GAP_BASE = 0.22;
const LAYER_GAP_PER_ARROW = 0.045;
const LAYER_GAP_MAX = 0.45;
/**
 * How much better (on the logarithmic misfit scale) an arrangement must fit the space before
 * a layer is split into several columns, or before the flow is turned by 90 degrees.
 */
const SPLIT_GAIN = 0.1;
const TURN_GAIN = 0.3;
/** The same for wrapping a long flow into one more band. */
const WRAP_GAIN = 0.25;
/** A flow with fewer layers than this is never wrapped. */
const MIN_COLUMNS_TO_WRAP = 5;
/** A flow is wrapped into at most this many bands. */
const MAX_BANDS = 4;
/** Space between two bands, as a share of the largest card: wider than the space between cards. */
const BAND_GAP_FRACTION = 0.5;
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

  // Step 4. Try the possible arrangements and keep the one that fits the space best.
  const sizes = children.map((child) => {
    const scale = scaleForWeight(child.weight);
    return { width: child.ratio * scale, height: scale };
  });
  let largestWidth = 0;
  let largestHeight = 0;
  for (const size of sizes) {
    largestWidth = Math.max(largestWidth, size.width);
    largestHeight = Math.max(largestHeight, size.height);
  }

  /**
   * Places the children for one choice of direction, largest layer length (`cap`), and
   * number of bands. A band is a run of layers; with several bands a long flow continues in
   * the next band, the way text continues on the next line.
   * Returns the rectangles and the width and height of the whole picture.
   */
  const arrange = (flowRight: boolean, cap: number, bandCount: number) => {
    // "Along" is the direction of the flow, "across" is the other one.
    const alongOf = (node: number) => (flowRight ? sizes[node]!.width : sizes[node]!.height);
    const acrossOf = (node: number) => (flowRight ? sizes[node]!.height : sizes[node]!.width);
    const alongUnit = flowRight ? largestWidth : largestHeight;
    const cardGap = (flowRight ? largestHeight : largestWidth) * CARD_GAP_FRACTION;
    const bandGap = (flowRight ? largestHeight : largestWidth) * BAND_GAP_FRACTION;

    // Split layers that are longer than the cap into equal pieces, side by side.
    const columns: number[][] = [];
    for (const members of layers) {
      const pieces = Math.ceil(members.length / cap);
      const size = Math.ceil(members.length / pieces);
      for (let i = 0; i < members.length; i += size) columns.push(members.slice(i, i + size));
    }
    // Count the arrows that run through the gap after each column. A link between columns
    // i and j passes every gap between them.
    const columnOf = new Int32Array(count).fill(-1);
    columns.forEach((members, c) => {
      for (const node of members) columnOf[node] = c;
    });
    const arrowsThrough = new Int32Array(columns.length);
    for (const link of links) {
      const from = columnOf[link.from];
      const to = columnOf[link.to];
      if (from === undefined || to === undefined || from < 0 || to < 0) continue;
      for (let c = Math.min(from, to); c < Math.max(from, to); c++) {
        arrowsThrough[c] = arrowsThrough[c]! + 1;
      }
    }
    const gapAfter = (column: number) =>
      alongUnit *
      Math.min(LAYER_GAP_MAX, LAYER_GAP_BASE + LAYER_GAP_PER_ARROW * arrowsThrough[column]!);
    const perBand = Math.ceil(columns.length / bandCount);
    const placed = new Float64Array(count * 4);
    let totalAlong = 0;
    let bandStart = 0; // position of the current band across the flow
    for (let first = 0; first < columns.length; first += perBand) {
      const band = columns.slice(first, first + perBand);
      // Every column is as thick as its largest card and as long as its cards and gaps.
      const thickness = band.map((members) => Math.max(...members.map(alongOf)));
      const lengths = band.map(
        (members) =>
          members.reduce((sum, node) => sum + acrossOf(node), 0) + (members.length - 1) * cardGap,
      );
      const bandLength = Math.max(...lengths);
      let along = 0;
      band.forEach((members, c) => {
        // Shorter columns are centred against the longest one of the band.
        let across = bandStart + (bandLength - lengths[c]!) / 2;
        for (const node of members) {
          const size = sizes[node]!;
          const alongPosition = along + (thickness[c]! - alongOf(node)) / 2;
          placed[node * 4] = flowRight ? alongPosition : across;
          placed[node * 4 + 1] = flowRight ? across : alongPosition;
          placed[node * 4 + 2] = size.width;
          placed[node * 4 + 3] = size.height;
          across += acrossOf(node) + cardGap;
        }
        // No gap after the last column of a band.
        along += thickness[c]! + (c < band.length - 1 ? gapAfter(first + c) : 0);
      });
      totalAlong = Math.max(totalAlong, along);
      bandStart += bandLength + bandGap;
    }
    const totalAcross = bandStart - bandGap;
    return {
      rects: placed,
      width: flowRight ? totalAlong : totalAcross,
      height: flowRight ? totalAcross : totalAlong,
      columnCount: columns.length,
    };
  };

  // The plain arrangement (the default direction, layers not split, one band) is kept unless
  // another one fits the space clearly better: every change makes the flow a little harder
  // to follow, so each one must earn its place.
  const tallest = Math.max(...layers.map((members) => members.length));
  const defaultRight = hints.direction ? hints.direction === "right" : targetRatio >= 1;
  const directions = hints.direction ? [defaultRight] : [defaultRight, !defaultRight];
  let best = arrange(defaultRight, tallest, 1);
  let bestCost = Math.abs(Math.log(best.width / best.height / targetRatio));
  for (const flowRight of directions) {
    for (let cap = tallest; cap >= 1; cap--) {
      for (let bands = 1; bands <= MAX_BANDS; bands++) {
        const candidate = arrange(flowRight, cap, bands);
        // A short flow stays in one line: it is easier to follow than a wrapped one.
        if (
          bands > 1 &&
          (candidate.columnCount < MIN_COLUMNS_TO_WRAP || bands > candidate.columnCount)
        ) {
          break;
        }
        const cost =
          Math.abs(Math.log(candidate.width / candidate.height / targetRatio)) +
          (flowRight === defaultRight ? 0 : TURN_GAIN) +
          (cap < tallest ? SPLIT_GAIN : 0) +
          (bands - 1) * WRAP_GAIN;
        // Strictly better only: on a tie the earlier, plainer arrangement stays.
        if (cost < bestCost - 1e-9) {
          best = candidate;
          bestCost = cost;
        }
      }
    }
  }
  rects.set(best.rects);
  return rects;
};
