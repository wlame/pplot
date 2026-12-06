/**
 * Computes the layout of a whole map by running one strategy per container, and converts
 * layouts to and from their JSON form.
 */
import { DEFAULT_CONFIG, type LayoutConfig } from "../config";
import { CARD_RATIO, CONTENT_BOX, CONTENT_RATIO } from "../geometry";
import { childrenOf, type MapIndex, ROOT } from "../tree";
import type { CompiledMap, LayoutJson, Problem, Rect4 } from "../types";
import { getLayout } from "./registry";
import type { LayoutChild, SiblingLink } from "./strategy";

/**
 * A computed layout. `rects` holds four numbers per node, at position `nodeIndex * 4`:
 * x, y, width and height as fractions (0 to 1) of the parent's rectangle. For top-level
 * nodes the parent is the invisible root rectangle, whose shape is `rootRatio`.
 */
export interface LayoutTable {
  rootRatio: number;
  rects: Float64Array;
}

/** Used for a container whose children are not linked to each other. */
const DEFAULT_STRATEGY = "grid";
/** Used for a container whose children are linked, unless a hint says otherwise. */
const LINKED_STRATEGY = "layered";
/** Used for a container whose children have lanes, unless a hint says otherwise. */
const LANES_STRATEGY = "lanes";

/** True for a weight that an author may give: a finite number above 0. */
function isUsableWeight(weight: unknown): weight is number {
  return typeof weight === "number" && Number.isFinite(weight) && weight > 0;
}

/**
 * The default weight of a node that has `inside` nodes in it, at any depth.
 *
 * A container with more content gets a larger card, so that its preview and, later, its
 * inner cards have room. The weight grows in steps, one step per doubling of the content:
 * adding one node somewhere deep inside therefore rarely changes any size, which keeps the
 * map stable while it is edited.
 */
export function contentWeight(
  inside: number,
  settings: LayoutConfig = DEFAULT_CONFIG.layout,
): number {
  if (!(inside > 0)) return 1;
  return Math.min(
    settings.maxContentWeight,
    1 + settings.weightPerDoubling * Math.floor(Math.log2(1 + inside)),
  );
}

/** For every node, the number of nodes inside it at any depth. */
function countInside(index: MapIndex): Int32Array {
  const inside = new Int32Array(index.nodes.length);
  // Visit deeper nodes first, so that a node is complete before it is added to its parent.
  const order = Array.from(index.nodes.keys()).sort((a, b) => index.depth[b]! - index.depth[a]!);
  for (const ix of order) {
    const parent = index.parent[ix]!;
    if (parent !== ROOT) inside[parent] = inside[parent]! + inside[ix]! + 1;
  }
  return inside;
}

/**
 * Lays out every container of the map, including the invisible root.
 * The result depends only on the map, so the same map always gives the same layout.
 */
export function computeLayout(
  index: MapIndex,
  links?: Map<number, Array<[number, number, number]>>,
  settings: LayoutConfig = DEFAULT_CONFIG.layout,
): { layout: LayoutTable; problems: Problem[] } {
  const rects = new Float64Array(index.nodes.length * 4);
  const problems: Problem[] = [];
  let rootRatio = CARD_RATIO;
  const inside = countInside(index);

  for (let container = ROOT; container < index.nodes.length; container++) {
    const kids = childrenOf(index, container);
    if (kids.length === 0) continue;

    const node = container === ROOT ? undefined : index.nodes[container]!;
    const hints = node?.layout ?? {};
    // Links between this container's children, with child positions instead of node indexes.
    const between = links?.get(container) ?? [];
    const positionOf = new Map(kids.map((ix, position) => [ix, position] as const));
    const siblingLinks: SiblingLink[] = between.map(([from, to, weight]) => ({
      from: positionOf.get(from)!,
      to: positionOf.get(to)!,
      weight,
    }));
    // Children with lanes are placed in their lanes, linked or not.
    const hasLanes = kids.some((ix) => {
      const lane = index.nodes[ix]!.lane;
      return typeof lane === "string" && lane.trim() !== "";
    });
    const automatic = hasLanes
      ? LANES_STRATEGY
      : siblingLinks.length > 0
        ? LINKED_STRATEGY
        : DEFAULT_STRATEGY;
    let strategy = getLayout(hints.strategy ?? automatic);
    if (!strategy) {
      problems.push({
        severity: "warning",
        code: "unknown-layout",
        message: `Node "${node?.id}" asks for the unknown layout "${hints.strategy}". The grid layout is used.`,
        nodeId: node?.id,
      });
      strategy = getLayout(DEFAULT_STRATEGY)!;
    }

    // A weight written by the author wins. Otherwise the size follows the content.
    const children: LayoutChild[] = kids.map((ix) => {
      const given = index.nodes[ix]!.weight;
      return {
        weight: isUsableWeight(given) ? given : contentWeight(inside[ix]!, settings),
        ratio: CARD_RATIO,
        lane: typeof index.nodes[ix]!.lane === "string" ? index.nodes[ix]!.lane : undefined,
      };
    });
    const raw = strategy({
      targetRatio: container === ROOT ? CARD_RATIO : CONTENT_RATIO,
      children,
      links: siblingLinks,
      hints,
      settings,
    });

    // Bounding box of what the strategy produced, in the strategy's units.
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < kids.length; i++) {
      minX = Math.min(minX, raw[i * 4]!);
      minY = Math.min(minY, raw[i * 4 + 1]!);
      maxX = Math.max(maxX, raw[i * 4]! + raw[i * 4 + 2]!);
      maxY = Math.max(maxY, raw[i * 4 + 1]! + raw[i * 4 + 3]!);
    }
    // A strategy may ask for more room than the box around the children.
    if (raw.length >= (kids.length + 1) * 4) {
      const at = kids.length * 4;
      minX = Math.min(minX, raw[at]!);
      minY = Math.min(minY, raw[at + 1]!);
      maxX = Math.max(maxX, raw[at]! + raw[at + 2]!);
      maxY = Math.max(maxY, raw[at + 1]! + raw[at + 3]!);
    }
    const boxWidth = maxX - minX;
    const boxHeight = maxY - minY;

    if (container === ROOT) {
      // The root rectangle IS the bounding box: top-level nodes are stored as shares of it.
      rootRatio = boxWidth / boxHeight;
      kids.forEach((ix, i) => {
        rects[ix * 4] = (raw[i * 4]! - minX) / boxWidth;
        rects[ix * 4 + 1] = (raw[i * 4 + 1]! - minY) / boxHeight;
        rects[ix * 4 + 2] = raw[i * 4 + 2]! / boxWidth;
        rects[ix * 4 + 3] = raw[i * 4 + 3]! / boxHeight;
      });
      continue;
    }

    // Work in units where the container is CARD_RATIO wide and 1 high, so that one unit has
    // the same length in both directions. Fit the box into the content area without
    // stretching, and keep a weight-1 card within the maximum share of the container.
    const areaWidth = CONTENT_BOX.w * CARD_RATIO;
    const areaHeight = CONTENT_BOX.h;
    const scale = Math.min(areaWidth / boxWidth, areaHeight / boxHeight, settings.maxChildWidth);
    const offsetX = CONTENT_BOX.x * CARD_RATIO + (areaWidth - boxWidth * scale) / 2;
    const offsetY = CONTENT_BOX.y + (areaHeight - boxHeight * scale) / 2;
    kids.forEach((ix, i) => {
      rects[ix * 4] = (offsetX + (raw[i * 4]! - minX) * scale) / CARD_RATIO;
      rects[ix * 4 + 1] = offsetY + (raw[i * 4 + 1]! - minY) * scale;
      rects[ix * 4 + 2] = (raw[i * 4 + 2]! * scale) / CARD_RATIO;
      rects[ix * 4 + 3] = raw[i * 4 + 3]! * scale;
    });
  }
  return { layout: { rootRatio, rects }, problems };
}

/** Converts a layout to its JSON form, keyed by node id. */
export function layoutToJson(index: MapIndex, table: LayoutTable): LayoutJson {
  // Entries are collected first and turned into an object in one step. Assigning
  // `object[id] = ...` would misbehave for the valid id "__proto__".
  const entries: Array<[string, Rect4]> = [];
  index.nodes.forEach((node, ix) => {
    const at = ix * 4;
    entries.push([
      node.id,
      [table.rects[at]!, table.rects[at + 1]!, table.rects[at + 2]!, table.rects[at + 3]!],
    ]);
  });
  return { rootRatio: table.rootRatio, rects: Object.fromEntries(entries) };
}

/** How far a stored fraction may leave the range 0 to 1 before the layout is rejected. */
const FRACTION_TOLERANCE = 1e-6;
/** How far a stored rectangle's shape may differ from the card shape (relative). */
const SHAPE_TOLERANCE = 1e-4;
/** A stored rectangle narrower than this share of its parent is rejected as unusable. */
const MIN_STORED_FRACTION = 1e-9;

/**
 * Reads a stored layout. Returns null when it cannot be trusted: a node is missing, a value
 * is not a finite number, or a rectangle is outside its parent.
 */
export function layoutFromJson(index: MapIndex, json: LayoutJson): LayoutTable | null {
  if (typeof json !== "object" || json === null) return null;
  if (!(Number.isFinite(json.rootRatio) && json.rootRatio > 0)) return null;
  if (typeof json.rects !== "object" || json.rects === null) return null;
  const rects = new Float64Array(index.nodes.length * 4);
  for (let ix = 0; ix < index.nodes.length; ix++) {
    const id = index.nodes[ix]!.id;
    // `Object.hasOwn` ignores inherited properties, so an id such as "constructor" is safe.
    const rect = Object.hasOwn(json.rects, id) ? json.rects[id] : undefined;
    if (!Array.isArray(rect) || rect.length !== 4) return null;
    const [x, y, w, h] = rect;
    if (![x, y, w, h].every((v) => typeof v === "number" && Number.isFinite(v))) return null;
    const inside =
      w > 0 &&
      h > 0 &&
      x >= -FRACTION_TOLERANCE &&
      y >= -FRACTION_TOLERANCE &&
      x + w <= 1 + FRACTION_TOLERANCE &&
      y + h <= 1 + FRACTION_TOLERANCE;
    if (!inside) return null;
    // Every card must have the card shape, because the camera derives heights from widths.
    // For a nested node that means equal fractions; for a top-level node the root shape counts.
    const shape = index.parent[ix] === ROOT ? (w * json.rootRatio) / h / CARD_RATIO : w / h;
    if (Math.abs(shape - 1) > SHAPE_TOLERANCE || w < MIN_STORED_FRACTION) return null;
    rects.set(rect, ix * 4);
  }
  return { rootRatio: json.rootRatio, rects };
}

/**
 * The layout to use for a map: the stored one when it is valid, otherwise a computed one.
 * A stored layout that had to be replaced is reported as a warning.
 */
export function resolveLayout(
  index: MapIndex,
  map: CompiledMap,
  links?: Map<number, Array<[number, number, number]>>,
  settings: LayoutConfig = DEFAULT_CONFIG.layout,
  ignoreStored = false,
): { layout: LayoutTable; problems: Problem[] } {
  if (map.layout === undefined || ignoreStored) return computeLayout(index, links, settings);
  const stored = layoutFromJson(index, map.layout);
  if (stored) return { layout: stored, problems: [] };
  const computed = computeLayout(index, links, settings);
  return {
    layout: computed.layout,
    problems: [
      {
        severity: "warning",
        code: "bad-layout",
        message: "The stored layout does not match the nodes. A new layout was computed.",
      },
      ...computed.problems,
    ],
  };
}
