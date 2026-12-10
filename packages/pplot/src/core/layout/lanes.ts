/**
 * The lanes strategy: the children of a container stand in named lanes.
 *
 * A lane is a band with a name: a stage of a pipeline, a tier of an architecture, a team.
 * With the direction "right" the lanes are columns from the left to the right; with "down"
 * they are rows from the top to the bottom. Inside a lane the cards keep the order in which
 * the author wrote them. The strategy ignores links.
 *
 * Two words are used below. The "main" direction is the one in which the lanes follow each
 * other. The "cross" direction is the other one, along which the cards of a lane are lined up.
 */
import { DEFAULT_CONFIG } from "../config";
import { type MapIndex, ROOT } from "../tree";
import type { MapLink, MapNode, NodeId } from "../types";
import { scaleForWeight } from "./grid";
import type { LayoutRequest, LayoutStrategy } from "./strategy";

/**
 * Height of the strip at the top of a lane that carries its name, as a share of the height
 * of the smallest card in the container. The strategy and the drawing code both use it: the
 * strategy keeps the strip free, and the drawing code writes the name there.
 */
export const LANE_TITLE_SHARE = 0.32;

/** A lane with one card only still gets this much room around it, as a share of the title strip. */
const LONE_LANE_PAD_SHARE = 0.25;

/**
 * The lanes of a container, in display order: first the lanes that the container lists
 * (`layout.lanes`), then the other lanes in the order in which the children name them. The
 * lane "" holds the children without a lane; it comes last unless the list places it.
 */
export function laneOrder(
  listed: readonly unknown[] | undefined,
  laneOfChild: readonly string[],
): string[] {
  const order: string[] = [];
  const add = (name: string) => {
    if (!order.includes(name)) order.push(name);
  };
  const used = new Set(laneOfChild);
  // A listed lane that no child uses is left out: an empty band would say nothing.
  for (const name of listed ?? []) if (typeof name === "string" && used.has(name)) add(name);
  for (const name of laneOfChild) if (name !== "") add(name);
  if (used.has("")) add("");
  return order;
}

/** A rectangle in any unit, as plain numbers. */
export interface LaneRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** One lane as it is drawn: its name and the band behind its cards. */
export interface LaneBand extends LaneRect {
  name: string;
  /** Height of the strip at the top of the band that carries the name. */
  titleHeight: number;
}

/**
 * Finds the bands of the lanes from the rectangles of the cards.
 *
 * Nothing but the cards' rectangles is stored in a layout, so the bands are worked out from
 * them: each lane's cards, with the title strip above them, form a block; the border between
 * two bands is half-way between two blocks.
 *
 * @param cards The rectangle of every child, in any one unit (pixels when drawing).
 * @param laneOfCard For every child, the position of its lane in `names`.
 * @param names The lanes in display order.
 * @param columns True when the lanes are columns (direction "right").
 */
export function laneBands(
  cards: readonly LaneRect[],
  laneOfCard: readonly number[],
  names: readonly string[],
  columns: boolean,
): LaneBand[] {
  if (cards.length === 0) return [];
  let smallest = Number.POSITIVE_INFINITY;
  for (const card of cards) smallest = Math.min(smallest, card.h);
  const strip = smallest * LANE_TITLE_SHARE;

  // The block of each lane: the box around its cards, with the title strip on top.
  const blocks = names.map(() => ({
    left: Number.POSITIVE_INFINITY,
    top: Number.POSITIVE_INFINITY,
    right: Number.NEGATIVE_INFINITY,
    bottom: Number.NEGATIVE_INFINITY,
  }));
  cards.forEach((card, i) => {
    const block = blocks[laneOfCard[i]!];
    if (!block) return;
    block.left = Math.min(block.left, card.x);
    block.top = Math.min(block.top, card.y - strip);
    block.right = Math.max(block.right, card.x + card.w);
    block.bottom = Math.max(block.bottom, card.y + card.h);
  });
  const used = blocks
    .map((block, position) => ({ block, name: names[position]! }))
    .filter(({ block }) => Number.isFinite(block.left));
  const start = (b: (typeof blocks)[number]) => (columns ? b.left : b.top);
  const end = (b: (typeof blocks)[number]) => (columns ? b.right : b.bottom);

  // Room around the outer lanes: half the smallest gap between two lanes.
  let gap = Number.POSITIVE_INFINITY;
  for (let i = 1; i < used.length; i++) {
    gap = Math.min(gap, start(used[i]!.block) - end(used[i - 1]!.block));
  }
  const pad = Number.isFinite(gap) ? Math.max(0, gap / 2) : strip * LONE_LANE_PAD_SHARE;

  // Across the lanes, every band has the same extent: that of all cards together.
  let crossStart = Number.POSITIVE_INFINITY;
  let crossEnd = Number.NEGATIVE_INFINITY;
  for (const { block } of used) {
    crossStart = Math.min(crossStart, columns ? block.top : block.left - pad);
    crossEnd = Math.max(crossEnd, columns ? block.bottom + pad : block.right + pad);
  }
  return used.map(({ block, name }, i) => {
    const before = used[i - 1]?.block;
    const after = used[i + 1]?.block;
    const mainStart = before
      ? (end(before) + start(block)) / 2
      : start(block) - (columns ? pad : 0);
    const mainEnd = after ? (end(block) + start(after)) / 2 : end(block) + pad;
    return columns
      ? {
          name,
          x: mainStart,
          y: crossStart,
          w: mainEnd - mainStart,
          h: crossEnd - crossStart,
          titleHeight: strip,
        }
      : {
          name,
          x: crossStart,
          y: mainStart,
          w: crossEnd - crossStart,
          h: mainEnd - mainStart,
          titleHeight: strip,
        };
  });
}

/** The lanes of one container: their names, and the lane of every child. */
export interface LaneInfo {
  names: string[];
  /** For every child, in declared order, the position of its lane in `names`. */
  laneOfChild: number[];
  /** True when the lanes are columns. */
  columns: boolean;
}

/**
 * The lanes of a container, or null when it does not use the lanes layout. A container uses
 * it when its layout hint names the strategy, or when it names no strategy and at least one
 * of its children has a lane.
 */
export function lanesOf(index: MapIndex, container: number): LaneInfo | null {
  if (container === ROOT) return null;
  const node = index.nodes[container]!;
  const children = index.children[container]!;
  const strategy = node.layout?.strategy;
  const lanes = children.map((child) => {
    const lane = index.nodes[child]!.lane;
    return typeof lane === "string" ? lane.trim() : "";
  });
  const wanted =
    strategy === "lanes" || (strategy === undefined && lanes.some((lane) => lane !== ""));
  if (!wanted || children.length === 0) return null;
  const names = laneOrder(node.layout?.lanes, lanes);
  return {
    names,
    laneOfChild: lanes.map((lane) => names.indexOf(lane)),
    columns: node.layout?.direction !== "down",
  };
}

/** Lays the children out in lanes. */
export const lanesLayout: LayoutStrategy = (request: LayoutRequest): Float64Array => {
  const { children, hints, targetRatio } = request;
  const settings = request.settings ?? DEFAULT_CONFIG.layout;
  const count = children.length;
  // One more rectangle than children: the room that the lanes need (see `LayoutStrategy`).
  const rects = new Float64Array((count + 1) * 4);
  if (count === 0) return rects.subarray(0, 0);

  const columns = hints.direction !== "down";
  const laneNames = children.map((child) => child.lane?.trim() ?? "");
  const names = laneOrder(hints.lanes, laneNames);
  const members: number[][] = names.map(() => []);
  laneNames.forEach((name, child) => {
    members[names.indexOf(name)]!.push(child);
  });

  // Card sizes. `main` and `cross` are the card's sizes in the two directions.
  const widths = children.map((child) => child.ratio * scaleForWeight(child.weight));
  const heights = children.map((child) => scaleForWeight(child.weight));
  const main = columns ? widths : heights;
  const cross = columns ? heights : widths;
  const largest = (values: number[]) => values.reduce((a, b) => Math.max(a, b), 0);
  const strip =
    heights.reduce((a, b) => Math.min(a, b), Number.POSITIVE_INFINITY) * LANE_TITLE_SHARE;
  const gapMain = settings.cardGap * largest(main);
  const gapCross = settings.cardGap * largest(cross);
  const laneGap = settings.laneGap * largest(main);

  /**
   * Places every card for one limit of cards per line. A lane with more cards than the
   * limit continues on a second line beside the first. Returns the size of the result.
   */
  const arrange = (limit: number): { width: number; height: number } => {
    let laneStart = 0;
    let mainEnd = 0;
    let crossEnd = 0;
    for (const lane of members) {
      // In rows, each lane has its own title strip above its cards.
      let lineStart = laneStart + (columns ? 0 : strip);
      for (let first = 0; first < lane.length; first += limit) {
        const line = lane.slice(first, first + limit);
        const lineMain = largest(line.map((child) => main[child]!));
        // In columns, the title strip lies above the first card of every lane.
        let at = columns ? strip : 0;
        for (const child of line) {
          const mainAt = lineStart + (lineMain - main[child]!) / 2;
          rects[child * 4] = columns ? mainAt : at;
          rects[child * 4 + 1] = columns ? at : mainAt;
          rects[child * 4 + 2] = widths[child]!;
          rects[child * 4 + 3] = heights[child]!;
          at += cross[child]! + gapCross;
        }
        crossEnd = Math.max(crossEnd, at - gapCross);
        mainEnd = lineStart + lineMain;
        lineStart = mainEnd + gapMain;
      }
      laneStart = mainEnd + laneGap;
    }
    return columns ? { width: mainEnd, height: crossEnd } : { width: crossEnd, height: mainEnd };
  };

  // Try every limit and keep the one whose shape is closest to the space. A larger limit
  // wins a tie: lanes then stay in one line, which is easier to read.
  const longest = largest(members.map((lane) => lane.length));
  let bestLimit = longest;
  let bestMisfit = Number.POSITIVE_INFINITY;
  for (let limit = longest; limit >= 1; limit--) {
    const size = arrange(limit);
    const misfit = Math.abs(Math.log(size.width / size.height / targetRatio));
    if (misfit < bestMisfit - 1e-12) {
      bestMisfit = misfit;
      bestLimit = limit;
    }
  }
  const size = arrange(bestLimit);

  // The room the lanes need: the cards, the title strips, and space around the outer bands.
  const pad = Math.max(laneGap / 2, strip * LONE_LANE_PAD_SHARE);
  rects[count * 4] = -pad;
  rects[count * 4 + 1] = 0;
  rects[count * 4 + 2] = size.width + 2 * pad;
  rects[count * 4 + 3] = size.height + pad;
  return rects;
};

/** A link that goes against the direction of a flow: from its lane to the same or an earlier one. */
export interface FlowProblem {
  /** Position of the link in the map's list. */
  linkIndex: number;
  /** The container whose lanes flow forward. */
  container: NodeId;
  fromLane: string;
  toLane: string;
}

/**
 * Finds the links that go against a flow. A container with `layout: { flow: forward }`
 * treats its lanes as the stages of a flow: every link between two of its children (or
 * nodes inside them) must go to a later lane. Children without a lane are not checked.
 *
 * It works on the plain lists, before an index exists: a node's id is the path of its
 * ancestors, so the child of a flow container that holds a link end is found by walking
 * the end's path.
 */
export function flowProblems(nodes: readonly MapNode[], links: readonly MapLink[]): FlowProblem[] {
  const flows = new Set(nodes.filter((node) => node.layout?.flow === "forward").map((n) => n.id));
  if (flows.size === 0) return [];
  // For each child of a flow container: its container, and the position of its lane.
  const stageOf = new Map<NodeId, { container: NodeId; lane: number; name: string }>();
  for (const container of flows) {
    const children = nodes.filter((node) => node.parentId === container);
    const lanes = children.map((child) =>
      typeof child.lane === "string" ? child.lane.trim() : "",
    );
    const holder = nodes.find((node) => node.id === container);
    const order = laneOrder(holder?.layout?.lanes, lanes);
    children.forEach((child, position) => {
      const name = lanes[position]!;
      if (name !== "") stageOf.set(child.id, { container, lane: order.indexOf(name), name });
    });
  }
  /** The stages that hold an end, by container: walks the end's path from the top. */
  const stagesOf = (end: string) => {
    const found = new Map<NodeId, { lane: number; name: string }>();
    const parts = end.split("/");
    for (let length = 1; length <= parts.length; length++) {
      const stage = stageOf.get(parts.slice(0, length).join("/"));
      if (stage) found.set(stage.container, stage);
    }
    return found;
  };
  const problems: FlowProblem[] = [];
  links.forEach((link, linkIndex) => {
    const from = stagesOf(link.from);
    for (const [container, to] of stagesOf(link.to)) {
      const start = from.get(container);
      if (start && start.lane >= to.lane) {
        problems.push({ linkIndex, container, fromLane: start.name, toLane: to.name });
      }
    }
  });
  return problems;
}
