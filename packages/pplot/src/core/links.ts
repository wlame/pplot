/**
 * Links at every zoom level.
 *
 * Links are defined between detailed nodes, but a reader often looks at closed containers.
 * So each end of a link is shown on its "stand-in": the deepest node on that side that is
 * currently visible. Links that share both stand-ins are merged into one arrow with a count.
 *
 * While a container opens, both levels are visible for a moment. Every node gets a
 * "presence" from 0 to 1: how much it currently is the thing the reader sees there (a closed
 * card has presence 1; a fully open container has presence 0, because its children took
 * over). An arrow between two stand-ins is drawn with the product of their presences as its
 * strength. The merged arrow therefore fades out exactly while the finer arrows fade in.
 */
import { anchorPlacement, type Camera, childPlacement, type Viewport } from "./camera";
import {
  childVisibility,
  type DetailSettings,
  FRAME_OPENNESS,
  MIN_VISIBLE_ALPHA,
  openness,
} from "./detail";
import type { LayoutTable } from "./layout/compute";
import { type MapIndex, ROOT } from "./tree";
import type { CompiledMap } from "./types";

/** The drawable links of a map, in a compact form. Build once per data load. */
export interface LinkTable {
  count: number;
  /** Node index of each link's start and end. */
  from: Int32Array;
  to: Int32Array;
  weight: Float64Array;
  /** Position of each link in the map's `links` list, to get back to its label and kind. */
  original: Int32Array;
  /** The kind of each link as a position in `kindNames`, or -1 for a link without a kind. */
  kind: Int32Array;
  kindNames: string[];
}

/** True when `ancestor` is `node` or contains it. */
export function isAncestorOrSelf(index: MapIndex, ancestor: number, node: number): boolean {
  if (ancestor === ROOT) return true;
  let at = node;
  while (at !== ROOT && index.depth[at]! > index.depth[ancestor]!) at = index.parent[at]!;
  return at === ancestor;
}

/**
 * Collects the links that can be drawn. A link from a node to its ancestor or to its
 * descendant has no sensible arrow and is left out (validation reports it as a warning). A
 * link from a node to itself is kept: it is drawn as a loop (a transition of a state
 * machine that stays in its state).
 */
export function buildLinks(index: MapIndex, map: CompiledMap): LinkTable {
  const links = map.links ?? [];
  const from: number[] = [];
  const to: number[] = [];
  const weight: number[] = [];
  const original: number[] = [];
  const kind: number[] = [];
  const kindNames: string[] = [];
  const kindIndex = new Map<string, number>();
  links.forEach((link, i) => {
    const a = index.ixById.get(link.from);
    const b = index.ixById.get(link.to);
    if (a === undefined || b === undefined) return;
    if (a !== b && (isAncestorOrSelf(index, a, b) || isAncestorOrSelf(index, b, a))) return;
    from.push(a);
    to.push(b);
    weight.push(typeof link.weight === "number" && link.weight > 0 ? link.weight : 1);
    original.push(i);
    if (typeof link.kind === "string" && link.kind !== "") {
      let position = kindIndex.get(link.kind);
      if (position === undefined) {
        position = kindNames.length;
        kindNames.push(link.kind);
        kindIndex.set(link.kind, position);
      }
      kind.push(position);
    } else {
      kind.push(-1);
    }
  });
  return {
    count: from.length,
    from: Int32Array.from(from),
    to: Int32Array.from(to),
    weight: Float64Array.from(weight),
    original: Int32Array.from(original),
    kind: Int32Array.from(kind),
    kindNames,
  };
}

/**
 * Screen rectangles and presences of nodes for one frame, computed on demand and remembered.
 * Unlike the drawing walk, it can answer for nodes that are off screen, which link ends need.
 */
export class FramePlacements {
  readonly left: Float64Array;
  readonly top: Float64Array;
  readonly width: Float64Array;
  readonly height: Float64Array;
  /** How much the node itself is what the reader sees at its place (0 to 1). */
  readonly presence: Float64Array;
  /** How visible the node's children are (0 to 1), including the effect of its ancestors. */
  readonly #childAlpha: Float64Array;
  /** How far the node is open (0 to 1); 0 for a node without children. */
  readonly #open: Float64Array;
  /** The cards of the current frame (see `cardsInView`), worked out when first asked for. */
  #cards: number[] = [];
  #cardsFrame = -1;
  /** Frame number in which each node was computed; anything else is stale. */
  readonly #stamp: Int32Array;
  #frame = 0;
  #viewport: Viewport = { width: 0, height: 0 };
  #detail!: DetailSettings;
  #root = { left: 0, top: 0, width: 0, height: 0 };

  constructor(
    private readonly index: MapIndex,
    private readonly layout: LayoutTable,
  ) {
    const n = index.nodes.length;
    this.left = new Float64Array(n);
    this.top = new Float64Array(n);
    this.width = new Float64Array(n);
    this.height = new Float64Array(n);
    this.presence = new Float64Array(n);
    this.#childAlpha = new Float64Array(n);
    this.#open = new Float64Array(n);
    this.#stamp = new Int32Array(n);
  }

  /** Starts a new frame. Everything computed before is forgotten. */
  begin(camera: Camera, viewport: Viewport, detail: DetailSettings): void {
    this.#frame++;
    this.#viewport = viewport;
    this.#detail = detail;
    // Place the anchor and everything above it. Those nodes cover the view, so they are
    // fully open: presence 0, children fully visible.
    let placement = anchorPlacement(camera, this.layout);
    let at = camera.anchor;
    while (at !== ROOT) {
      this.#store(
        at,
        placement.left,
        placement.top,
        placement.width,
        placement.height,
        1,
        at !== camera.anchor,
      );
      const at4 = at * 4;
      const rects = this.layout.rects;
      const width = placement.width / rects[at4 + 2]!;
      const height = placement.height / rects[at4 + 3]!;
      placement = {
        left: placement.left - rects[at4]! * width,
        top: placement.top - rects[at4 + 1]! * height,
        width,
        height,
      };
      at = this.index.parent[at]!;
    }
    this.#root = placement;
  }

  #store(
    ix: number,
    l: number,
    t: number,
    w: number,
    h: number,
    alpha: number,
    forcedOpen: boolean,
  ): void {
    this.#stamp[ix] = this.#frame;
    this.left[ix] = l;
    this.top[ix] = t;
    this.width[ix] = w;
    this.height[ix] = h;
    const isContainer = this.index.children[ix]!.length > 0;
    const open = forcedOpen ? 1 : isContainer ? openness(w, h, this.#viewport, this.#detail) : 0;
    const visibility = childVisibility(open);
    this.presence[ix] = alpha * (1 - visibility);
    this.#childAlpha[ix] = alpha * visibility;
    this.#open[ix] = open;
  }

  /**
   * The nodes that are drawn as cards in this frame and touch the view: everything that is
   * less than half open, and at least half visible. Cards are drawn above the arrows, so
   * these are the nodes that can hide a piece of an arrow. Open containers are frames,
   * drawn below the arrows; their children are looked at in turn.
   */
  cardsInView(): readonly number[] {
    if (this.#cardsFrame === this.#frame) return this.#cards;
    this.#cardsFrame = this.#frame;
    const cards: number[] = [];
    // A list of nodes still to look at, in place of recursion: a deep tree cannot overflow.
    const pending: number[] = [...this.index.topLevel];
    while (pending.length > 0) {
      const node = pending.pop()!;
      this.ensure(node);
      if (this.width[node]! < MIN_END_PX || !this.onScreen(node)) continue;
      const alpha = this.presence[node]! + this.#childAlpha[node]!;
      if (this.#open[node]! < FRAME_OPENNESS) {
        if (alpha >= 0.5) cards.push(node);
        continue;
      }
      if (this.#childAlpha[node]! >= MIN_VISIBLE_ALPHA) {
        for (const child of this.index.children[node]!) pending.push(child);
      }
    }
    this.#cards = cards;
    return cards;
  }

  /** Makes sure the rectangle and presence of a node are known for this frame. */
  ensure(ix: number): void {
    if (this.#stamp[ix] === this.#frame) return;
    // Collect the chain of unknown ancestors, then compute it from the top down. A loop with
    // a list is used instead of recursion, so a very deep tree cannot overflow the stack.
    const chain: number[] = [];
    let at = ix;
    while (at !== ROOT && this.#stamp[at] !== this.#frame) {
      chain.push(at);
      at = this.index.parent[at]!;
    }
    for (let i = chain.length - 1; i >= 0; i--) {
      const node = chain[i]!;
      const parent = this.index.parent[node]!;
      const p =
        parent === ROOT
          ? this.#root
          : {
              left: this.left[parent]!,
              top: this.top[parent]!,
              width: this.width[parent]!,
              height: this.height[parent]!,
            };
      const c = childPlacement(p, this.layout, node);
      const alpha = parent === ROOT ? 1 : this.#childAlpha[parent]!;
      this.#store(node, c.left, c.top, c.width, c.height, alpha, false);
    }
  }

  /**
   * True when the node's rectangle touches the view. Call `ensure` first.
   * @param margin Extra space around the view that still counts, as a share of the view's
   *   size. With 1, a node up to one view away on any side counts as "near".
   */
  onScreen(ix: number, margin = 0): boolean {
    const extraX = this.#viewport.width * margin;
    const extraY = this.#viewport.height * margin;
    return (
      this.left[ix]! < this.#viewport.width + extraX &&
      this.top[ix]! < this.#viewport.height + extraY &&
      this.left[ix]! + this.width[ix]! > -extraX &&
      this.top[ix]! + this.height[ix]! > -extraY
    );
  }

  /**
   * True when the straight line between the centres of two nodes passes through the view.
   * An arrow between two nodes that are both off screen is still worth drawing then: the
   * reader is looking at its middle.
   */
  lineCrossesView(a: number, b: number): boolean {
    const x0 = this.left[a]! + this.width[a]! / 2;
    const y0 = this.top[a]! + this.height[a]! / 2;
    const x1 = this.left[b]! + this.width[b]! / 2;
    const y1 = this.top[b]! + this.height[b]! / 2;
    // Clip the line against the view, one border after the other (Liang-Barsky).
    let enter = 0;
    let leave = 1;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const borders: Array<[number, number]> = [
      [-dx, x0],
      [dx, this.#viewport.width - x0],
      [-dy, y0],
      [dy, this.#viewport.height - y0],
    ];
    for (const [p, q] of borders) {
      if (p === 0) {
        if (q < 0) return false; // parallel to this border and outside it
      } else if (p < 0) {
        enter = Math.max(enter, q / p);
      } else {
        leave = Math.min(leave, q / p);
      }
    }
    return enter <= leave;
  }
}

/** One arrow to draw: all links between the same pair of stand-ins, in the same direction. */
export interface LinkGroup {
  from: number;
  to: number;
  /** Strength from 0 to 1: the product of the two stand-ins' presences. */
  strength: number;
  /** Sum of the weights of the member links. */
  weight: number;
  /** Number of member links. */
  count: number;
  /** One member (an index into the link table), for the caption of a group of one. */
  firstLink: number;
  /** The kind shared by all members (a position in `kindNames`), -1 for none, -2 when they differ. */
  kind: number;
  /** True when at least one member is a marked link (see `groupLinks`). */
  marked: boolean;
  /** The smallest step number among the marked members, or 0 when none has one. */
  step: number;
}

/** Marked links, by their position in the map's `links` list. */
export interface LinkMarks {
  /** 1 for a marked link. */
  flags: Uint8Array;
  /** The step number of each link, 0 for none. */
  steps: Float64Array;
}

/** Which links `groupLinks` uses, and which of them are marked. */
export interface LinkFilter {
  /**
   * One flag per link kind (at position `kind + 1`; position 0 is for links without a
   * kind). Links whose flag is set are left out.
   */
  hiddenKinds?: Uint8Array | undefined;
  /** One flag per link of the table: only links whose flag is 1 are used. Null: all. */
  drawn?: Uint8Array | null;
  /**
   * Which links are marked (by the chosen tags and conditions). A group remembers whether it
   * has a marked member, and the smallest step number among them.
   */
  marks?: LinkMarks | null;
}

/** Value of `LinkGroup.kind` for an arrow whose links have different kinds. */
export const MIXED_KINDS = -2;

/** A node up to this many view sizes outside the view still counts as "near" it. */
export const NEAR_VIEW_MARGIN = 0.5;

/** A stand-in narrower than this cannot carry an arrow end. */
const MIN_END_PX = 6;

/**
 * Groups the links for the current frame.
 *
 * For each link, every visible ancestor of each end is a candidate stand-in, weighted by its
 * presence. In a still picture exactly one candidate per side has presence; during an
 * opening two do. A pair is left out only when both stand-ins are far from the view and
 * the line between them does not pass through it.
 *
 * @param filter Optional: which links take part and which are marked (see `LinkFilter`).
 */
export function groupLinks(
  index: MapIndex,
  links: LinkTable,
  placements: FramePlacements,
  into: Map<number, LinkGroup> = new Map(),
  filter: LinkFilter = {},
): Map<number, LinkGroup> {
  const { hiddenKinds, drawn, marks } = filter;
  into.clear();
  const n = index.nodes.length;
  const sideA: number[] = [];
  const sideB: number[] = [];

  /** Fills `out` with the ancestors-or-self of `ix` that are present and large enough. */
  const candidates = (ix: number, out: number[]) => {
    out.length = 0;
    placements.ensure(ix);
    for (let at = ix; at !== ROOT; at = index.parent[at]!) {
      if (placements.presence[at]! >= MIN_VISIBLE_ALPHA && placements.width[at]! >= MIN_END_PX)
        out.push(at);
    }
  };

  for (let i = 0; i < links.count; i++) {
    // A link kind that the reader switched off: position `kind + 1`, so "no kind" is 0.
    if (hiddenKinds?.[links.kind[i]! + 1]) continue;
    // A link that the arrow mode leaves out (see `drawnLinks` in `arrows.ts`).
    if (drawn && drawn[i] !== 1) continue;
    candidates(links.from[i]!, sideA);
    if (sideA.length === 0) continue;
    candidates(links.to[i]!, sideB);
    // A link from a node to itself is a loop on that node: drawn only while the node itself
    // is what the reader sees, never on a container around it.
    const isLoop = links.from[i] === links.to[i];
    if (isLoop && sideA[0] !== links.from[i]) continue;
    for (const a of isLoop ? sideA.slice(0, 1) : sideA) {
      for (const b of isLoop ? [a] : sideB) {
        // Both ends inside the same closed container: there is nothing to draw between them.
        if (!isLoop && (isAncestorOrSelf(index, a, b) || isAncestorOrSelf(index, b, a))) continue;
        // Keep the arrow while either end is near the view or its line passes through it.
        // Dropping it the moment both ends leave would make arrows vanish while zooming in.
        if (
          !placements.onScreen(a, NEAR_VIEW_MARGIN) &&
          !placements.onScreen(b, NEAR_VIEW_MARGIN) &&
          !placements.lineCrossesView(a, b)
        ) {
          continue;
        }
        const strength = placements.presence[a]! * placements.presence[b]!;
        if (strength < MIN_VISIBLE_ALPHA) continue;
        const key = a * n + b;
        const group = into.get(key);
        const marked = marks ? marks.flags[links.original[i]!] === 1 : false;
        const step = marked ? (marks?.steps[links.original[i]!] ?? 0) : 0;
        if (group) {
          group.weight += links.weight[i]!;
          group.count++;
          if (group.kind !== links.kind[i]!) group.kind = MIXED_KINDS;
          if (marked) {
            group.marked = true;
            if (step > 0 && (group.step === 0 || step < group.step)) group.step = step;
          }
        } else {
          into.set(key, {
            from: a,
            to: b,
            strength,
            weight: links.weight[i]!,
            count: 1,
            firstLink: i,
            kind: links.kind[i]!,
            marked,
            step,
          });
        }
      }
    }
  }
  return into;
}

/**
 * The links between the direct children of each container, merged per pair of children.
 * Layout strategies use them to place linked children near each other.
 * Returns, per container index (and under ROOT), a list of [fromChild, toChild, weight].
 */
export function siblingLinks(
  index: MapIndex,
  links: LinkTable,
): Map<number, Array<[number, number, number]>> {
  const merged = new Map<number, Map<number, [number, number, number]>>();
  const n = index.nodes.length;
  for (let i = 0; i < links.count; i++) {
    // Climb both ends to the same depth, then together, until they share a parent.
    let a = links.from[i]!;
    let b = links.to[i]!;
    while (index.depth[a]! > index.depth[b]!) a = index.parent[a]!;
    while (index.depth[b]! > index.depth[a]!) b = index.parent[b]!;
    while (index.parent[a] !== index.parent[b]) {
      a = index.parent[a]!;
      b = index.parent[b]!;
    }
    if (a === b) continue;
    const container = index.parent[a]!;
    let perPair = merged.get(container);
    if (!perPair) {
      perPair = new Map();
      merged.set(container, perPair);
    }
    const key = a * n + b;
    const entry = perPair.get(key);
    if (entry) entry[2] += links.weight[i]!;
    else perPair.set(key, [a, b, links.weight[i]!]);
  }
  const result = new Map<number, Array<[number, number, number]>>();
  for (const [container, perPair] of merged) result.set(container, [...perPair.values()]);
  return result;
}

/** Which nodes stay bright while one node is in focus (hovered or selected). */
export interface Emphasis {
  /** The focus node and the stand-ins it is linked with. They and everything inside them stay bright. */
  whole: Set<number>;
  /** The containers around those nodes. They stay bright themselves; their other content is dimmed. */
  path: Set<number>;
  /** Keys (as used in the group map) of the arrows that touch the focus. */
  groups: Set<number>;
}

/**
 * Works out what to highlight for a focus node: the node, the arrows that touch it (or
 * something inside it, or the closed container it is hidden in), and the nodes at their
 * other ends.
 */
export function emphasisFor(
  index: MapIndex,
  groups: Map<number, LinkGroup>,
  focus: number,
): Emphasis {
  const whole = new Set<number>([focus]);
  const path = new Set<number>();
  const related = new Set<number>();
  const touches = (standIn: number) =>
    isAncestorOrSelf(index, focus, standIn) || isAncestorOrSelf(index, standIn, focus);
  for (const [key, group] of groups) {
    if (!touches(group.from) && !touches(group.to)) continue;
    related.add(key);
    whole.add(group.from);
    whole.add(group.to);
  }
  for (const node of whole) {
    for (let at = index.parent[node]!; at !== ROOT; at = index.parent[at]!) path.add(at);
  }
  return { whole, path, groups: related };
}

/** True when the two nodes are the same or one contains the other. */
function related(index: MapIndex, a: number, b: number): boolean {
  return isAncestorOrSelf(index, a, b) || isAncestorOrSelf(index, b, a);
}

/**
 * What to highlight for one arrow, given the pair of stand-ins it joined when it was chosen.
 * The pair stays meaningful while the reader zooms: after an end opens, the arrows of the
 * nodes inside it are highlighted; after it closes into a container, that container's arrow.
 */
export function emphasisForPair(
  index: MapIndex,
  groups: Map<number, LinkGroup>,
  from: number,
  to: number,
): Emphasis {
  const whole = new Set<number>();
  const path = new Set<number>();
  const matching = new Set<number>();
  for (const [key, group] of groups) {
    if (!related(index, from, group.from) || !related(index, to, group.to)) continue;
    matching.add(key);
    whole.add(group.from);
    whole.add(group.to);
  }
  for (const node of whole) {
    for (let at = index.parent[node]!; at !== ROOT; at = index.parent[at]!) path.add(at);
  }
  return { whole, path, groups: matching };
}

/**
 * The links behind one arrow: every link that starts inside `from` and ends inside `to`.
 * Returns positions in the link table.
 */
export function linksOfPair(index: MapIndex, links: LinkTable, from: number, to: number): number[] {
  const members: number[] = [];
  for (let i = 0; i < links.count; i++) {
    if (
      isAncestorOrSelf(index, from, links.from[i]!) &&
      isAncestorOrSelf(index, to, links.to[i]!)
    ) {
      members.push(i);
    }
  }
  return members;
}

/**
 * What stays bright while a tag is in focus: the nodes that carry the tag (with everything
 * inside them), the containers around them, and the arrows that join two bright nodes.
 * With `onlyMarkedArrows`, the bright arrows are instead those with a marked link: the tags
 * then describe a path through the map, and an arrow that merely joins two of its nodes is
 * not part of it.
 */
export function emphasisForNodes(
  index: MapIndex,
  groups: Map<number, LinkGroup>,
  nodes: readonly number[],
  onlyMarkedArrows = false,
): Emphasis {
  const whole = new Set<number>(nodes);
  const path = new Set<number>();
  for (const node of whole) {
    for (let at = index.parent[node]!; at !== ROOT; at = index.parent[at]!) path.add(at);
  }
  // A stand-in counts as bright when it is a tagged node, lies inside one, or contains one.
  const bright = (standIn: number): boolean => {
    if (path.has(standIn)) return true;
    for (let at = standIn; at !== ROOT; at = index.parent[at]!) if (whole.has(at)) return true;
    return false;
  };
  const matching = new Set<number>();
  for (const [key, group] of groups) {
    if (onlyMarkedArrows ? group.marked : bright(group.from) && bright(group.to)) matching.add(key);
  }
  return { whole, path, groups: matching };
}
