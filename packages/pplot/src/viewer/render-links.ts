/**
 * Draws the arrows of one frame, on top of the cards.
 */
import type { Viewport } from "../core/camera";
import { inCentre, touchesCentre } from "../core/centre";
import { type ScreenBox, moveClear } from "../core/clearance";
import { type ArrowConfig, DEFAULT_CONFIG } from "../core/config";
import { conditionOf, linkCaption } from "../core/conditions";
import { clamp, symbolBox } from "../core/geometry";
import { type LinkStyle, linkStyleOf } from "../core/link-kinds";
import {
  exitPoint,
  partsInside,
  pointAlong,
  routeControl,
  routeOrthogonal,
  routeSides,
  type Side,
  separateLanes,
  spreadPorts,
} from "../core/route";
import { type Detour, MAX_DETOUR_OBSTACLES, roomOfPiece, routeAround } from "../core/route-grid";
import { truncateToWidth } from "../core/text";
import { labelOf, type MapIndex, ROOT } from "../core/tree";
import {
  type Emphasis,
  type FramePlacements,
  isAncestorOrSelf,
  type LinkGroup,
  type LinkTable,
} from "../core/links";
import type { MapLink } from "../core/types";
import type { Ctx2D, RenderCaches } from "./render";
import type { Theme } from "./theme";

/** Everything needed to draw the arrows of one frame. */
export interface LinkFrame {
  index: MapIndex;
  /** The map's own link list, for captions. */
  source: readonly MapLink[];
  links: LinkTable;
  groups: Map<number, LinkGroup>;
  placements: FramePlacements;
  viewport: Viewport;
  theme: Theme;
  /** What is highlighted, or null when nothing is in focus. */
  emphasis: Emphasis | null;
  /** Key of the arrow under the pointer, or null. It is drawn stronger. */
  hoveredGroup?: number | null;
  /** When given, it is emptied and then filled with the shape of every arrow drawn, for hit testing. */
  shapes?: ArrowShape[];
  /** When given, it is emptied and then filled with the labels drawn for off-screen ends. */
  edgeLabels?: EdgeLabel[];
  /**
   * When given, it is emptied and then filled with the parts of arrows that lie behind
   * cards. Draw them with `drawHiddenParts` after the cards.
   */
  hidden?: HiddenPart[];
  /**
   * How arrows are drawn. "orthogonal" (the default) uses horizontal and vertical pieces with
   * rounded corners; "curved" uses one bowed line. An arrow to something off screen is
   * always curved.
   */
  style?: "orthogonal" | "curved";
  /** The arrow settings in force. The defaults are used when they are not given. */
  settings?: ArrowConfig;
  /** The margin of the centre of the view. The default is used when it is not given. */
  centreInset?: number;
  /**
   * Parts of the view that controls cover (the search box, the panels, the buttons). A label
   * for an off-screen end slides along its edge until it is clear of them.
   */
  covered?: readonly ScreenBox[];
  /**
   * For a node drawn as a symbol (a pseudo-state), its shape: arrows then end at the symbol
   * instead of the empty place around it. Null or absent for every other node.
   */
  symbolShape?: (ix: number) => string | null;
  /** The look of the arrows of link kinds that have a style (`readLinkKinds`). */
  linkStyles?: ReadonlyMap<string, LinkStyle>;
}

/**
 * A part of an arrow that lies behind a card which is not one of its ends. Arrows are drawn
 * below the cards, so such a part cannot be seen, and what is left of the arrow looks as if
 * it started at that card. The part is drawn again over the card, faint and dashed: an
 * arrow that passes behind a card then reads as passing, not as arriving.
 */
export interface HiddenPart {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** The opacity the arrow itself was drawn with. */
  alpha: number;
  lineWidth: number;
  /** True for an arrow of the focus, drawn in the accent colour. */
  related: boolean;
}

/** The dash pattern of a hidden part, in pixels: drawn, then left out. */
const HIDDEN_DASH = [3, 4];

/**
 * Draws the parts of arrows that lie behind cards (`LinkFrame.hidden`), over the cards.
 * Call it after the cards are drawn.
 */
export function drawHiddenParts(
  ctx: Ctx2D,
  parts: readonly HiddenPart[],
  theme: Theme,
  settings: ArrowConfig = DEFAULT_CONFIG.arrows,
): void {
  if (parts.length === 0 || settings.hiddenOpacity <= 0) return;
  ctx.setLineDash(HIDDEN_DASH);
  for (const part of parts) {
    ctx.globalAlpha = part.alpha * settings.hiddenOpacity;
    ctx.strokeStyle = part.related ? theme.accent : theme.link;
    ctx.lineWidth = part.lineWidth;
    ctx.beginPath();
    ctx.moveTo(part.x0, part.y0);
    ctx.lineTo(part.x1, part.y1);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
}

/** Dash patterns of the lines, in pixels: drawn, then left out. */
const LINE_DASHES: Readonly<Record<LinkStyle["line"], number[]>> = {
  solid: [],
  dashed: [6, 4],
  dotted: [1.5, 3.5],
};
const NO_STYLES: ReadonlyMap<string, LinkStyle> = new Map();

/** A label at the edge of the view that names an arrow end which is off screen. */
export interface EdgeLabel {
  /** The node the label names. Clicking the label flies there. */
  node: number;
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The edge label under a point, if any. Returns the node it names. */
export function edgeLabelAt(labels: readonly EdgeLabel[], px: number, py: number): number | null {
  for (const label of labels) {
    if (
      px >= label.left &&
      px < label.left + label.width &&
      py >= label.top &&
      py < label.top + label.height
    ) {
      return label.node;
    }
  }
  return null;
}

/** Distance of edge labels from the border of the view, and their largest text width. */
const EDGE_LABEL_INSET_PX = 16;
const EDGE_LABEL_MAX_TEXT_PX = 150;
/** Where the label at an arrow's end sits: this far along the line, and this far to its side. */
const END_LABEL_ALONG_PX = 16;
const END_LABEL_SIDE_PX = 9;
/** Free space between an edge label and a control it is moved away from. */
const EDGE_LABEL_CLEARANCE_PX = 4;

/** The line of one drawn arrow, as corner points in CSS pixels. A curve is stored as short pieces. */
export interface ArrowShape {
  /** Key of the arrow in the group map. */
  key: number;
  /** x, y pairs along the arrow, from its start to its end. */
  points: number[];
}

/** How close, in pixels, the pointer must be to an arrow to count as "on" it. */
export const ARROW_HIT_PX = 7;
/** A curve is stored as this many short straight pieces. */
const CURVE_PIECES = 16;

/**
 * The arrow nearest to a point, if one is within {@link ARROW_HIT_PX}. Returns its key.
 * Every arrow is stored as a chain of straight pieces, so one check serves curves and corners.
 */
export function arrowAt(shapes: readonly ArrowShape[], px: number, py: number): number | null {
  let best: number | null = null;
  let bestDistance = ARROW_HIT_PX;
  for (const shape of shapes) {
    const points = shape.points;
    for (let i = 2; i < points.length; i += 2) {
      // Distance from the point to the piece between two neighbouring corner points.
      const ax = points[i - 2]!;
      const ay = points[i - 1]!;
      const dx = points[i]! - ax;
      const dy = points[i + 1]! - ay;
      const lengthSquared = dx * dx + dy * dy;
      const along =
        lengthSquared === 0
          ? 0
          : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSquared));
      const distance = Math.hypot(px - (ax + dx * along), py - (ay + dy * along));
      if (distance < bestDistance) {
        bestDistance = distance;
        best = shape.key;
      }
    }
  }
  return best;
}

/** How far the curve bows away from the straight line, as a share of its length. */
const BOW_FRACTION = 0.08;
const MIN_ARROW_LENGTH_PX = 6;
/** A caption may take up to this share of its arrow's length. */
const CAPTION_SHARE = 0.85;
/** Positions along an arrow (0 = start, 1 = end) that a pill tries, in this order. */
const PILL_POSITIONS = [0.5, 0.38, 0.62, 0.27, 0.73] as const;
/** Free space kept around a pill when looking for a place. */
const PILL_SPACING_PX = 6;
/** Arrow ends further than this outside the view are cut off, to keep canvas numbers small. */
const CLIP_MARGIN_PX = 400;

/** The point where the ray from a rectangle's centre towards (tx, ty) leaves the rectangle. */
function borderPoint(
  l: number,
  t: number,
  w: number,
  h: number,
  tx: number,
  ty: number,
): [number, number] {
  const cx = l + w / 2;
  const cy = t + h / 2;
  const dx = tx - cx;
  const dy = ty - cy;
  if (dx === 0 && dy === 0) return [cx, cy];
  // Scale the direction so that it just reaches the nearer pair of sides.
  const scale = Math.min(
    dx !== 0 ? w / 2 / Math.abs(dx) : Infinity,
    dy !== 0 ? h / 2 / Math.abs(dy) : Infinity,
  );
  return [cx + dx * scale, cy + dy * scale];
}

/** Moves a point that is far outside the view onto the clip border, along the line to `other`. */
function clipToView(
  x: number,
  y: number,
  ox: number,
  oy: number,
  viewport: Viewport,
): [number, number, boolean] {
  const minX = -CLIP_MARGIN_PX;
  const minY = -CLIP_MARGIN_PX;
  const maxX = viewport.width + CLIP_MARGIN_PX;
  const maxY = viewport.height + CLIP_MARGIN_PX;
  if (x >= minX && x <= maxX && y >= minY && y <= maxY) return [x, y, false];
  // Walk from `other` towards the point and stop at the first border that is reached.
  let t = 1;
  const dx = x - ox;
  const dy = y - oy;
  if (dx > 0) t = Math.min(t, (maxX - ox) / dx);
  if (dx < 0) t = Math.min(t, (minX - ox) / dx);
  if (dy > 0) t = Math.min(t, (maxY - oy) / dy);
  if (dy < 0) t = Math.min(t, (minY - oy) / dy);
  t = Math.max(0, t);
  return [ox + dx * t, oy + dy * t, true];
}

/** Everything worked out for one arrow before it is drawn. */
interface PlannedArrow {
  key: number;
  group: LinkGroup;
  /** Corner points of the line. */
  points: number[];
  /** True for a right-angle route, false for a curve. */
  rightAngled: boolean;
  /** The part of the line that is on screen, for placing the pill. Same as `points` for a curve. */
  visible: number[];
  /** For a curve: its control point. */
  cx: number;
  cy: number;
  startCut: boolean;
  endCut: boolean;
  /** The cards near the arrow, four numbers each, used to keep its pill off them. */
  obstacles: Float64Array;
  related: boolean;
  hovered: boolean;
  /** True for a loop from a card to itself. */
  loop?: boolean;
  /**
   * For an arrow that is led around cards: those cards and its own two, four numbers each.
   * Its pieces stay clear of them when they move into lanes.
   */
  boxes?: Float64Array;
}

/**
 * The line of a loop from a card to itself: out of the top border near the right corner,
 * around that corner, and back into the right border, where the head points in. It has
 * right angles with rounded corners, like the other arrows; its size follows the card,
 * within limits, so it stays small next to a large card.
 *
 * @returns The corner points, x and y in turn.
 */
export function selfLoop(left: number, top: number, width: number, height: number): number[] {
  const size = clamp(Math.min(width, height) * 0.45, 14, 48);
  const right = left + width;
  const startX = Math.max(left + width / 2, right - size);
  const endY = Math.min(top + height / 2, top + size);
  return [
    startX,
    top,
    startX,
    top - size,
    right + size,
    top - size,
    right + size,
    endY,
    right,
    endY,
  ];
}

const SIDE_NUMBER: Readonly<Record<Side, number>> = { right: 0, left: 1, bottom: 2, top: 3 };
/**
 * Cards up to this far outside the box around the two ends of an arrow count as in its way,
 * in pixels: a way around a card may leave that box.
 */
const DETOUR_REACH_PX = 120;

/**
 * Draws the arrows. Arrows related to the focus are drawn last, so they lie on top.
 *
 * The work is done in three steps. First every arrow is planned: which sides of its two
 * cards it uses. Then the ends on each side are spread out and the routes are computed, and
 * middle pieces that would lie on each other are moved into separate lanes. Only then is
 * everything drawn. This order is what lets parallel arrows run side by side.
 *
 * @returns How many arrows were drawn and how many were left out by the budget.
 */
export function drawLinks(
  ctx: Ctx2D,
  frame: LinkFrame,
  caches: RenderCaches,
): { drawn: number; omitted: number } {
  const { groups, placements, viewport, theme, emphasis } = frame;
  const arrows = frame.settings ?? DEFAULT_CONFIG.arrows;
  const centreInset = frame.centreInset ?? DEFAULT_CONFIG.view.centreInset;
  if (frame.shapes) frame.shapes.length = 0;
  if (frame.edgeLabels) frame.edgeLabels.length = 0;
  if (frame.hidden) frame.hidden.length = 0;
  if (groups.size === 0) return { drawn: 0, omitted: 0 };

  // Choose what to draw. Over the budget, the heaviest arrows win; related arrows always stay.
  let entries = [...groups.entries()];
  let omitted = 0;
  if (entries.length > arrows.maxDrawn) {
    const isRelated = (key: number) => emphasis?.groups.has(key) ?? false;
    entries.sort(
      (a, b) => Number(isRelated(b[0])) - Number(isRelated(a[0])) || b[1].weight - a[1].weight,
    );
    omitted = entries.length - arrows.maxDrawn;
    entries = entries.slice(0, arrows.maxDrawn);
  }
  // Without a focus only the strongest arrows are drawn. `hidden` counts the rest.
  let hidden = 0;
  const focused = emphasis !== null || frame.hoveredGroup != null;
  // An arrow is "in the centre" when one of its cards touches the centre of the view, or
  // the middle of the visible way between its cards lies there. These arrows are what the
  // reader is looking at: they win places in the budget and get their pills first.
  const centralKeys = new Set<number>();
  for (const [key, group] of entries) {
    const { from: a, to: b } = group;
    const midX =
      (clamp(placements.left[a]! + placements.width[a]! / 2, 0, viewport.width) +
        clamp(placements.left[b]! + placements.width[b]! / 2, 0, viewport.width)) /
      2;
    const midY =
      (clamp(placements.top[a]! + placements.height[a]! / 2, 0, viewport.height) +
        clamp(placements.top[b]! + placements.height[b]! / 2, 0, viewport.height)) /
      2;
    const touches = (ix: number) =>
      touchesCentre(
        placements.left[ix]!,
        placements.top[ix]!,
        placements.width[ix]!,
        placements.height[ix]!,
        viewport,
        centreInset,
      );
    if (touches(a) || touches(b) || inCentre(midX, midY, viewport, centreInset))
      centralKeys.add(key);
  }
  if (!focused && entries.length > arrows.maxQuiet) {
    entries.sort(
      (a, b) =>
        Number(centralKeys.has(b[0])) - Number(centralKeys.has(a[0])) ||
        b[1].weight - a[1].weight ||
        a[0] - b[0],
    );
    hidden = entries.length - arrows.maxQuiet;
    entries = entries.slice(0, arrows.maxQuiet);
  }
  const total = groups.size;
  if (emphasis) {
    entries.sort((a, b) => Number(emphasis.groups.has(a[0])) - Number(emphasis.groups.has(b[0])));
  }

  /** The box an arrow ends at: the card, or the symbol of a pseudo-state. */
  const rectOf = (ix: number): [number, number, number, number] => {
    const left = placements.left[ix]!;
    const top = placements.top[ix]!;
    const width = placements.width[ix]!;
    const height = placements.height[ix]!;
    const shape = frame.symbolShape?.(ix) ?? null;
    return shape ? symbolBox(shape, left, top, width, height) : [left, top, width, height];
  };
  const centreX = (ix: number) => placements.left[ix]! + placements.width[ix]! / 2;
  const centreY = (ix: number) => placements.top[ix]! + placements.height[ix]! / 2;
  const useRightAngles = frame.style !== "curved";

  // The cards of the frame. A card that is not one of the two ends of an arrow, and is not
  // inside or around one of them, is in the way of that arrow: the arrow should not pass
  // behind it, and its pill should not cover it.
  const cards = placements.cardsInView();
  const cardRects = new Float64Array(cards.length * 4);
  cards.forEach((card, i) => {
    cardRects.set(rectOf(card), i * 4);
  });
  /** True when one of the two nodes is the other, or lies inside it. */
  const isKin = (u: number, v: number) =>
    isAncestorOrSelf(frame.index, u, v) || isAncestorOrSelf(frame.index, v, u);
  let scratch = new Float64Array(64);
  /**
   * Fills `scratch` with the cards in the way of an arrow between the stand-ins a and b:
   * those that touch the box around the two, with some room for a way around. Returns how
   * many there are.
   */
  const cardsInWay = (a: number, b: number): number => {
    const [al, at, aw, ah] = rectOf(a);
    const [bl, bt, bw, bh] = rectOf(b);
    const minX = Math.min(al, bl) - DETOUR_REACH_PX;
    const minY = Math.min(at, bt) - DETOUR_REACH_PX;
    const maxX = Math.max(al + aw, bl + bw) + DETOUR_REACH_PX;
    const maxY = Math.max(at + ah, bt + bh) + DETOUR_REACH_PX;
    let count = 0;
    for (let i = 0; i < cards.length; i++) {
      const left = cardRects[i * 4]!;
      const top = cardRects[i * 4 + 1]!;
      const width = cardRects[i * 4 + 2]!;
      const height = cardRects[i * 4 + 3]!;
      if (left > maxX || top > maxY || left + width < minX || top + height < minY) continue;
      const card = cards[i]!;
      if (isKin(card, a) || isKin(card, b)) continue;
      if (count * 4 + 4 > scratch.length) {
        const larger = new Float64Array(scratch.length * 2);
        larger.set(scratch);
        scratch = larger;
      }
      scratch[count * 4] = left;
      scratch[count * 4 + 1] = top;
      scratch[count * 4 + 2] = width;
      scratch[count * 4 + 3] = height;
      count++;
    }
    return count;
  };
  /** How much of a line lies behind the first `count` cards of `scratch`, in pixels. */
  const lengthBehind = (points: readonly number[], count: number): number => {
    const parts = partsInside(points, scratch, count, 1);
    let total = 0;
    for (let i = 0; i < parts.length; i += 4) {
      total += Math.hypot(parts[i + 2]! - parts[i]!, parts[i + 3]! - parts[i + 1]!);
    }
    return total;
  };
  /**
   * When there are more cards in the way than the search can take, keeps those nearest to
   * the straight line between the two ends at the front of `scratch`. Returns how many.
   */
  const nearestToLine = (a: number, b: number, count: number): number => {
    if (count <= MAX_DETOUR_OBSTACLES) return count;
    const x0 = centreX(a);
    const y0 = centreY(a);
    const dx = centreX(b) - x0;
    const dy = centreY(b) - y0;
    const lengthSquared = dx * dx + dy * dy || 1;
    const ranked = Array.from({ length: count }, (_, i) => {
      const cx = scratch[i * 4]! + scratch[i * 4 + 2]! / 2;
      const cy = scratch[i * 4 + 1]! + scratch[i * 4 + 3]! / 2;
      const t = clamp(((cx - x0) * dx + (cy - y0) * dy) / lengthSquared, 0, 1);
      return { i, distance: Math.hypot(cx - (x0 + t * dx), cy - (y0 + t * dy)) };
    });
    ranked.sort((u, v) => u.distance - v.distance || u.i - v.i);
    const kept = new Float64Array(MAX_DETOUR_OBSTACLES * 4);
    ranked.slice(0, MAX_DETOUR_OBSTACLES).forEach(({ i }, position) => {
      kept.set(scratch.subarray(i * 4, i * 4 + 4), position * 4);
    });
    scratch.set(kept);
    return MAX_DETOUR_OBSTACLES;
  };
  const detourSettings = { clearance: arrows.clearance, bendCost: arrows.bendCost };
  /** How many more arrows may be led around cards in this frame. */
  let detoursLeft = arrows.maxDetours;

  // ---- Step 1: which side of which card each arrow uses ----
  // Sides and entry points are worked out for every arrow, near or far, so that an arrow
  // keeps the same points when its cards move out of the view.
  const sidesOf = new Map<number, { from: Side; to: Side }>();
  /** The arrows that are led around cards, with the way found for them in this step. */
  const detours = new Map<number, Detour>();
  /** For each used side of a card (key: node * 4 + side), the arrows that end there. */
  const usersOfSide = new Map<number, Array<{ key: number; isFrom: boolean; order: number }>>();
  if (useRightAngles) {
    // The plain route of every arrow, and the arrows whose plain route passes behind a card.
    const behind: Array<{ key: number; group: LinkGroup; hidden: number; rank: number }> = [];
    entries.forEach(([key, group], position) => {
      const { from: a, to: b } = group;
      // A loop from a card to itself has a fixed shape (see `selfLoop`).
      if (a === b) return;
      const sides = routeSides(rectOf(a), rectOf(b));
      if (!sides) return;
      sidesOf.set(key, sides);
      if (arrows.maxDetours <= 0) return;
      const count = cardsInWay(a, b);
      if (count === 0) return;
      // The ends are taken in the middle of their sides, where a single arrow will have them.
      const sideways = sides.from === "left" || sides.from === "right";
      const plain = routeOrthogonal(rectOf(a), rectOf(b), scratch, count, 0, {
        from: sideways ? centreY(a) : centreX(a),
        to: sideways ? centreY(b) : centreX(b),
      });
      const hidden = plain ? lengthBehind(plain, count) : 0;
      if (hidden <= 0) return;
      // When there are more than can be handled, the arrows of the focus come first, then
      // those in the centre of the view, then the others in their order.
      const related = frame.hoveredGroup === key || (emphasis?.groups.has(key) ?? false);
      const rank = (related ? 0 : 2) + (centralKeys.has(key) ? 0 : 1);
      behind.push({ key, group, hidden, rank: rank * entries.length + position });
    });
    behind.sort((u, v) => u.rank - v.rank);
    for (const { key, group, hidden } of behind.slice(0, arrows.maxDetours)) {
      detoursLeft--;
      const { from: a, to: b } = group;
      const count = nearestToLine(a, b, cardsInWay(a, b));
      const detour = routeAround(rectOf(a), rectOf(b), scratch, count, detourSettings);
      // The way around is used only when less of it is hidden than of the plain route.
      if (!detour || lengthBehind(detour.points, count) > hidden - 1) continue;
      detours.set(key, detour);
      sidesOf.set(key, { from: detour.fromSide, to: detour.toSide });
    }
    for (const [key, group] of entries) {
      const sides = sidesOf.get(key);
      if (!sides) continue;
      const { from: a, to: b } = group;
      const register = (node: number, side: Side, isFrom: boolean, other: number) => {
        const sideKey = node * 4 + SIDE_NUMBER[side];
        let users = usersOfSide.get(sideKey);
        if (!users) {
          users = [];
          usersOfSide.set(sideKey, users);
        }
        // Ends are ordered by where the other card lies, so that arrows do not cross each
        // other right at the card.
        const horizontalSide = side === "left" || side === "right";
        users.push({ key, isFrom, order: horizontalSide ? centreY(other) : centreX(other) });
      };
      register(a, sides.from, true, b);
      register(b, sides.to, false, a);
    }
  }
  // ---- Step 2: a separate point for every arrow end on a side ----
  const portFrom = new Map<number, number>();
  const portTo = new Map<number, number>();
  for (const [sideKey, users] of usersOfSide) {
    const node = Math.floor(sideKey / 4);
    const side = sideKey % 4;
    const horizontalSide = side < 2;
    users.sort((u, v) => u.order - v.order || u.key - v.key || Number(u.isFrom) - Number(v.isFrom));
    const [boxLeft, boxTop, boxWidth, boxHeight] = rectOf(node);
    const positions = spreadPorts(
      horizontalSide ? boxTop : boxLeft,
      horizontalSide ? boxHeight : boxWidth,
      users.length,
      arrows.portSpacing,
    );
    users.forEach((user, i) => {
      (user.isFrom ? portFrom : portTo).set(user.key, positions[i]!);
    });
  }

  // ---- Step 3: the line of every arrow ----
  const planned: PlannedArrow[] = [];
  for (const [key, group] of entries) {
    const a = group.from;
    const b = group.to;
    const obstacleCount = cardsInWay(a, b);
    const hovered = frame.hoveredGroup === key;
    const related = hovered || (emphasis?.groups.has(key) ?? false);
    const plan: PlannedArrow = {
      key,
      group,
      points: [],
      visible: [],
      rightAngled: false,
      cx: 0,
      cy: 0,
      startCut: false,
      endCut: false,
      obstacles: scratch.slice(0, obstacleCount * 4),
      related,
      hovered,
    };

    if (a === b) {
      plan.points = selfLoop(...rectOf(a));
      plan.rightAngled = true;
      plan.loop = true;
      planned.push(plan);
      continue;
    }
    const sides = sidesOf.get(key);
    const found = detours.get(key);
    let route: number[] | null = null;
    if (sides && found) {
      // The way around the cards, now from and to the points that the ends were given. When
      // that search cannot finish, the way found in step 1 is used as it is.
      const count = nearestToLine(a, b, obstacleCount);
      const exact = routeAround(rectOf(a), rectOf(b), scratch, count, detourSettings, {
        fromSide: sides.from,
        fromAt: portFrom.get(key)!,
        toSide: sides.to,
        toAt: portTo.get(key)!,
      });
      route = (exact ?? found).points;
      // Its pieces may move into lanes only within the gaps between these cards.
      plan.boxes = new Float64Array(count * 4 + 8);
      plan.boxes.set(scratch.subarray(0, count * 4));
      plan.boxes.set(rectOf(a), count * 4);
      plan.boxes.set(rectOf(b), count * 4 + 4);
    } else if (sides) {
      route = routeOrthogonal(rectOf(a), rectOf(b), scratch, obstacleCount, 0, {
        from: portFrom.get(key)!,
        to: portTo.get(key)!,
      });
      // The ends have their final points only now. When the plain route passes behind a
      // card after all, a way around is looked for between the same two points.
      const hidden = route && detoursLeft > 0 ? lengthBehind(route, obstacleCount) : 0;
      if (route && hidden > 0) {
        detoursLeft--;
        const count = nearestToLine(a, b, obstacleCount);
        const around = routeAround(rectOf(a), rectOf(b), scratch, count, detourSettings, {
          fromSide: sides.from,
          fromAt: portFrom.get(key)!,
          toSide: sides.to,
          toAt: portTo.get(key)!,
        });
        if (around && lengthBehind(around.points, count) < hidden - 1) {
          route = around.points;
          plan.boxes = new Float64Array(count * 4 + 8);
          plan.boxes.set(scratch.subarray(0, count * 4));
          plan.boxes.set(rectOf(a), count * 4);
          plan.boxes.set(rectOf(b), count * 4 + 4);
        }
      }
    }
    // Every arrow that can be routed keeps its right angles, however far its cards are.
    // A curve is used only when the two cards are too close for a route, or by choice.
    if (route) {
      plan.points = route;
      plan.rightAngled = true;
    } else {
      // A curve between the borders of the two cards, cut where it leaves the view by far.
      let [x0, y0] = borderPoint(...rectOf(a), centreX(b), centreY(b));
      let [x1, y1] = borderPoint(...rectOf(b), centreX(a), centreY(a));
      [x0, y0, plan.startCut] = clipToView(x0, y0, x1, y1, viewport);
      [x1, y1, plan.endCut] = clipToView(x1, y1, x0, y0, viewport);
      if (Math.hypot(x1 - x0, y1 - y0) < MIN_ARROW_LENGTH_PX) continue;
      // The curve bows a little to one side, so A→B and B→A do not lie on each other, and
      // further when a card is in its way.
      const [cx, cy] = routeControl(x0, y0, x1, y1, scratch, obstacleCount, BOW_FRACTION);
      plan.cx = cx;
      plan.cy = cy;
      // Keep the curve as short straight pieces, for hit testing and for placing the pill.
      plan.points = [x0, y0];
      for (let i = 1; i <= CURVE_PIECES; i++) {
        const t = i / CURVE_PIECES;
        const u = 1 - t;
        plan.points.push(
          u * u * u * x0 + 3 * u * t * cx + t * t * t * x1,
          u * u * u * y0 + 3 * u * t * cy + t * t * t * y1,
        );
      }
    }
    planned.push(plan);
  }
  // Pieces that would lie on each other move into lanes side by side. A piece of a way
  // around cards stays within the gap between the cards beside it.
  separateLanes(
    planned.map((plan) => (plan.rightAngled && !plan.loop ? plan.points : null)),
    arrows.laneSpacing,
    (route, piece) => {
      const boxes = planned[route]!.boxes;
      return boxes
        ? roomOfPiece(planned[route]!.points, piece, boxes, boxes.length / 4)
        : undefined;
    },
  );

  // A right-angle route may reach far outside the view. Its points are pulled onto a box
  // around the view. Because every piece is horizontal or vertical, this changes nothing
  // of what is visible, and it keeps the numbers given to the canvas small.
  for (const plan of planned) {
    if (!plan.rightAngled) {
      plan.visible = plan.points;
      continue;
    }
    const points = plan.points;
    const last = points.length - 2;
    const tipX = points[last]!;
    const tipY = points[last + 1]!;
    const startX = points[0]!;
    const startY = points[1]!;
    plan.visible = points.slice();
    for (let i = 0; i < points.length; i += 2) {
      plan.visible[i] = Math.min(viewport.width, Math.max(0, points[i]!));
      plan.visible[i + 1] = Math.min(viewport.height, Math.max(0, points[i + 1]!));
      points[i] = Math.min(viewport.width + CLIP_MARGIN_PX, Math.max(-CLIP_MARGIN_PX, points[i]!));
      points[i + 1] = Math.min(
        viewport.height + CLIP_MARGIN_PX,
        Math.max(-CLIP_MARGIN_PX, points[i + 1]!),
      );
    }
    // An end that was pulled in is not the real end: no arrow head is drawn there.
    plan.endCut = points[last] !== tipX || points[last + 1] !== tipY;
    plan.startCut = points[0] !== startX || points[1] !== startY;
  }

  // The cards that can hide a part of an arrow: every card of the frame except the arrow's
  // own two ends, what is inside them, and the containers around them.
  let cardScratch = new Float64Array(32);
  /** Fills `cardScratch` with the cards that lie over the arrow's box; returns how many. */
  const cardsOver = (plan: PlannedArrow): number => {
    const { points, group } = plan;
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < points.length; i += 2) {
      minX = Math.min(minX, points[i]!);
      maxX = Math.max(maxX, points[i]!);
      minY = Math.min(minY, points[i + 1]!);
      maxY = Math.max(maxY, points[i + 1]!);
    }
    let count = 0;
    for (let i = 0; i < cards.length; i++) {
      const left = cardRects[i * 4]!;
      const top = cardRects[i * 4 + 1]!;
      if (left > maxX || top > maxY) continue;
      if (left + cardRects[i * 4 + 2]! < minX || top + cardRects[i * 4 + 3]! < minY) continue;
      const card = cards[i]!;
      if (isKin(card, group.from) || isKin(card, group.to)) continue;
      if (count * 4 + 4 > cardScratch.length) {
        const larger = new Float64Array(cardScratch.length * 2);
        larger.set(cardScratch);
        cardScratch = larger;
      }
      // A little inside the border, so a line along the border of a card is not "behind" it.
      cardScratch[count * 4] = left + 1;
      cardScratch[count * 4 + 1] = top + 1;
      cardScratch[count * 4 + 2] = cardRects[i * 4 + 2]! - 2;
      cardScratch[count * 4 + 3] = cardRects[i * 4 + 3]! - 2;
      count++;
    }
    return count;
  };

  // ---- Drawing ----
  ctx.setLineDash([]);
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  const font = `500 ${arrows.captionSize}px ${theme.font}`;
  ctx.font = font;
  const measure = (text: string): number => {
    const cacheKey = `${font}\n${text}`;
    let width = caches.textWidths.get(cacheKey);
    if (width === undefined) {
      width = ctx.measureText(text).width;
      caches.textWidths.set(cacheKey, width);
    }
    return width;
  };

  let drawn = 0;
  // Captions are drawn after all arrows, so that no arrow crosses a caption.
  const captions: Array<
    [text: string, x: number, y: number, width: number, alpha: number, related: boolean]
  > = [];
  // Ends that are off screen, to be labelled at the edge of the view after all arrows.
  const offScreen: Array<
    [node: number, x: number, y: number, related: boolean, outgoing: boolean, exact: boolean]
  > = [];
  for (const plan of planned) {
    const { key, group, points, related, hovered } = plan;
    const a = group.from;
    const b = group.to;
    const base = emphasis ? (related ? 1 : arrows.dimmedOpacity) : arrows.quietOpacity;
    const color = related ? theme.accent : theme.link;
    // The width follows the summed weight of the links behind the arrow. A link without a
    // written weight weighs 1, so an arrow of plain links grows with their number.
    const lineWidth =
      Math.min(arrows.maxWidth, 1 + Math.log2(Math.max(1, group.weight)) * arrows.widthStep) +
      (hovered ? 1 : 0);
    const last = points.length - 2;

    // The look of its kind; a merged arrow of mixed kinds has the plain look.
    const kindName =
      group.kind >= 0 ? frame.links.kindNames[group.kind]! : group.kind === -1 ? "" : null;
    const only =
      group.count === 1 ? frame.source[frame.links.original[group.firstLink]!] : undefined;
    const style = linkStyleOf(frame.linkStyles ?? NO_STYLES, kindName, only);

    ctx.globalAlpha = group.strength * base;
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.setLineDash(
      LINE_DASHES[style.line].map((length) => length * Math.max(1, lineWidth * 0.75)),
    );
    ctx.beginPath();
    ctx.moveTo(points[0]!, points[1]!);
    if (plan.rightAngled) {
      // Each inner corner is rounded: arcTo draws to the corner and bends towards the next point.
      for (let i = 2; i < last; i += 2) {
        ctx.arcTo(points[i]!, points[i + 1]!, points[i + 2]!, points[i + 3]!, arrows.cornerRadius);
      }
      ctx.lineTo(points[last]!, points[last + 1]!);
    } else {
      ctx.bezierCurveTo(plan.cx, plan.cy, plan.cx, plan.cy, points[last]!, points[last + 1]!);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    frame.shapes?.push({ key, points });
    if (frame.hidden) {
      const count = cardsOver(plan);
      const parts = partsInside(points, cardScratch, count);
      for (let i = 0; i < parts.length; i += 4) {
        frame.hidden.push({
          x0: parts[i]!,
          y0: parts[i + 1]!,
          x1: parts[i + 2]!,
          y1: parts[i + 3]!,
          alpha: group.strength * base,
          lineWidth,
          related,
        });
      }
    }
    // An end that is off screen gets a label. For a right-angle route the label goes where
    // the line leaves the view; for a curve, where the straight way to the card leaves it.
    const visibleEnd = plan.visible.length - 2;
    if (plan.loop) {
      // A loop starts and ends at one card: there is no far end to label.
    } else if (!placements.onScreen(b)) {
      if (plan.rightAngled) {
        offScreen.push([
          b,
          plan.visible[visibleEnd]!,
          plan.visible[visibleEnd + 1]!,
          related,
          true,
          true,
        ]);
      } else {
        offScreen.push([b, points[0]!, points[1]!, related, true, false]);
      }
    } else if (!placements.onScreen(a)) {
      if (plan.rightAngled) {
        offScreen.push([a, plan.visible[0]!, plan.visible[1]!, related, false, true]);
      } else {
        offScreen.push([a, points[last]!, points[last + 1]!, related, false, false]);
      }
    }

    if (!plan.endCut && style.head !== "none") {
      // The head points along the last piece of the line.
      const tipX = points[last]!;
      const tipY = points[last + 1]!;
      const hx = tipX - points[last - 2]!;
      const hy = tipY - points[last - 1]!;
      const hl = Math.hypot(hx, hy) || 1;
      const ux = hx / hl;
      const uy = hy / hl;
      const size = 6 + lineWidth * 1.5;
      ctx.beginPath();
      if (style.head === "open") {
        // Two strokes that meet at the tip.
        ctx.moveTo(tipX - ux * size - uy * size * 0.45, tipY - uy * size + ux * size * 0.45);
        ctx.lineTo(tipX, tipY);
        ctx.lineTo(tipX - ux * size + uy * size * 0.45, tipY - uy * size - ux * size * 0.45);
        ctx.stroke();
      } else {
        ctx.moveTo(tipX, tipY);
        ctx.lineTo(tipX - ux * size - uy * size * 0.45, tipY - uy * size + ux * size * 0.45);
        ctx.lineTo(tipX - ux * size + uy * size * 0.45, tipY - uy * size - ux * size * 0.45);
        ctx.closePath();
        ctx.fill();
      }
    }
    drawn++;
  }

  // Pills are placed in a second pass: first those of the focus, then those of arrows in
  // the centre, then the rest. An earlier pill keeps its place; a later one must avoid it.
  const pillRank = (plan: PlannedArrow) =>
    (plan.related ? 0 : 2) + (centralKeys.has(plan.key) ? 0 : 1);
  const pillOrder = planned.map((plan, i) => ({ plan, i }));
  pillOrder.sort((u, v) => pillRank(u.plan) - pillRank(v.plan) || u.i - v.i);
  for (const { plan } of pillOrder) {
    const { group, related } = plan;
    const a = group.from;
    const b = group.to;
    // The caption. Without a focus only merge counts are shown, to keep the overview calm.
    // The text label of a single link appears when the link belongs to the focus, or always
    // when it has an event, a condition or an action.
    // The pill is placed on the part of the arrow that is on screen, so it stays readable
    // while the arrow's cards are outside the view.
    const visible = plan.visible;
    let pathLength = 0;
    for (let i = 2; i < visible.length; i += 2) {
      pathLength += Math.hypot(visible[i]! - visible[i - 2]!, visible[i + 1]! - visible[i - 1]!);
    }
    if (pathLength < arrows.minCaptionLength) continue;
    if (!plan.rightAngled && (plan.startCut || plan.endCut)) continue;
    if (emphasis && !related) continue;
    const single = frame.source[frame.links.original[group.firstLink]!];
    // A single link in focus shows its own label. Otherwise the pill says what kind of
    // links the arrow stands for and how many: "calls 3", or "5 links" for mixed kinds.
    const own = single ? linkCaption(single) : "";
    const kindName = group.kind >= 0 ? frame.links.kindNames[group.kind]! : "";
    const summary =
      group.count > 1
        ? kindName !== ""
          ? `${kindName} ${group.count}`
          : `${group.count} links`
        : kindName;
    // A link with an event, a condition or an action says what makes it happen: that is
    // the point of a state machine or a branching flow, so its caption is always shown.
    const telling =
      single !== undefined &&
      (Boolean(single.event) || Boolean(single.action) || conditionOf(single) !== "");
    const plain = group.count === 1 && own !== "" && (related || telling) ? own : summary;
    // An arrow that is a numbered step of the scenario in focus shows its number first.
    const numbered = related && group.marked && group.step > 0;
    const caption = numbered ? (plain === "" ? `${group.step}` : `${group.step}. ${plain}`) : plain;
    if (caption === "") continue;
    // A caption that is too long for its arrow is never squeezed. A merged arrow falls back
    // to its bare count, which is the part that matters most; other text is cut with an ellipsis.
    const room = pathLength * CAPTION_SHARE;
    const fitting = measure(caption) > room && group.count > 1 ? `${group.count}` : caption;
    const shown = truncateToWidth(fitting, room, measure);
    if (shown === "") continue;
    const textWidth = measure(shown);
    // Find a free place for the pill along the arrow: the middle first, then towards the
    // ends. A place is free when the pill covers no card and no pill placed before it.
    const pillW = textWidth + 12 + PILL_SPACING_PX;
    const pillH = arrows.captionSize + 7 + PILL_SPACING_PX;
    const overlaps = (x: number, y: number, l: number, t: number, w: number, h: number) =>
      x - pillW / 2 < l + w && x + pillW / 2 > l && y - pillH / 2 < t + h && y + pillH / 2 > t;
    let placedX = Number.NaN;
    let placedY = Number.NaN;
    // Positions inside the centre of the view are tried first.
    const candidates = PILL_POSITIONS.map((t) => pointAlong(visible, t));
    const ordered = [
      ...candidates.filter(([x, y]) => inCentre(x, y, viewport, centreInset)),
      ...candidates.filter(([x, y]) => !inCentre(x, y, viewport, centreInset)),
    ];
    for (const [px, py] of ordered) {
      let free = !overlaps(px, py, ...rectOf(a)) && !overlaps(px, py, ...rectOf(b));
      for (let i = 0; free && i < plan.obstacles.length; i += 4) {
        const o = plan.obstacles;
        if (overlaps(px, py, o[i]!, o[i + 1]!, o[i + 2]!, o[i + 3]!)) free = false;
      }
      for (let i = 0; free && i < captions.length; i++) {
        const other = captions[i]!;
        const otherWidth = other[3] + 12;
        if (overlaps(px, py, other[1] - otherWidth / 2, other[2] - pillH / 2, otherWidth, pillH)) {
          free = false;
        }
      }
      if (free) {
        placedX = px;
        placedY = py;
        break;
      }
    }
    if (Number.isNaN(placedX)) {
      // No free place. A pill of the focus is shown all the same, in the middle; others are left out.
      if (!related) continue;
      [placedX, placedY] = pointAlong(visible, 0.5);
    }
    captions.push([shown, placedX, placedY, textWidth, group.strength, related]);
  }

  ctx.lineWidth = 1;
  for (const [caption, mx, my, textWidth, alpha, related] of captions) {
    const pillWidth = textWidth + 12;
    const pillHeight = arrows.captionSize + 7;
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.roundRect(mx - pillWidth / 2, my - pillHeight / 2, pillWidth, pillHeight, pillHeight / 2);
    ctx.fillStyle = theme.cardFill;
    ctx.fill();
    ctx.strokeStyle = related ? theme.accent : theme.cardBorder;
    ctx.stroke();
    ctx.fillStyle = theme.textMuted;
    ctx.fillText(caption, mx, my, textWidth);
  }

  // Labels at the two ends of a single link, such as the cardinality of a reference
  // ("0..*" at the table that refers, "1" at the table it refers to). Each label sits a
  // little along its end's piece of the line and a little to its side, so that it covers
  // neither the line nor the head. A merged arrow has none: its links may disagree.
  for (const plan of planned) {
    const { group, points, related } = plan;
    if (group.count !== 1 || plan.loop) continue;
    const link = frame.source[frame.links.original[group.firstLink]!];
    if (!link || (link.fromEnd === undefined && link.toEnd === undefined)) continue;
    const last = points.length - 2;
    // Both labels lie on the same side of the line: `side` turns the end's backward
    // direction around, so the side is that of the arrow's own direction.
    const ends: Array<
      [
        text: unknown,
        cut: boolean,
        x: number,
        y: number,
        towardX: number,
        towardY: number,
        side: number,
      ]
    > = [
      [link.fromEnd, plan.startCut, points[0]!, points[1]!, points[2]!, points[3]!, 1],
      [
        link.toEnd,
        plan.endCut,
        points[last]!,
        points[last + 1]!,
        points[last - 2]!,
        points[last - 1]!,
        -1,
      ],
    ];
    ctx.globalAlpha = group.strength * (emphasis ? (related ? 1 : arrows.dimmedOpacity) : 1);
    for (const [text, cut, x, y, towardX, towardY, side] of ends) {
      if (cut || (typeof text !== "string" && typeof text !== "number")) continue;
      const label = String(text);
      if (label === "") continue;
      const length = Math.hypot(towardX - x, towardY - y) || 1;
      const ux = (towardX - x) / length;
      const uy = (towardY - y) / length;
      const along = Math.min(END_LABEL_ALONG_PX, length / 2);
      const lx = x + ux * along - uy * END_LABEL_SIDE_PX * side;
      const ly = y + uy * along + ux * END_LABEL_SIDE_PX * side;
      const width = measure(label);
      ctx.fillStyle = theme.background;
      ctx.fillRect(
        lx - width / 2 - 2,
        ly - arrows.captionSize / 2 - 1,
        width + 4,
        arrows.captionSize + 2,
      );
      ctx.fillStyle = related ? theme.accent : theme.textMuted;
      ctx.fillText(label, lx, ly);
    }
  }

  // Labels for ends that are off screen: the name of the node, where the arrow leaves the
  // view. With a focus only the related ones are shown; without one, only when they are few.
  const wanted = offScreen.filter(([, , , related]) => (emphasis ? related : true));
  if (emphasis || frame.hoveredGroup != null || wanted.length <= arrows.maxEdgeLabels) {
    const seen = new Set<number>();
    ctx.lineWidth = 1;
    for (const [node, fromX, fromY, related, outgoing, exact] of wanted) {
      if (seen.has(node)) continue; // one label per node, however many arrows go there
      const at: [number, number] | null = exact
        ? [fromX, fromY]
        : exitPoint(
            fromX,
            fromY,
            centreX(node),
            centreY(node),
            viewport.width,
            viewport.height,
            EDGE_LABEL_INSET_PX,
          );
      if (!at) continue;
      seen.add(node);
      const name = labelOf(frame.index.nodes[node]!);
      // A long name is cut with an ellipsis; it is never squeezed to fit.
      const label = truncateToWidth(
        outgoing ? `→ ${name}` : `← ${name}`,
        EDGE_LABEL_MAX_TEXT_PX,
        measure,
      );
      if (label === "") continue;
      const textWidth = measure(label);
      const width = textWidth + 14;
      const height = arrows.captionSize + 9;
      // Keep the whole label inside the view, and out from under the controls. A label on the
      // top or the bottom edge slides sideways; one on the left or the right edge, up or down.
      const isOnTopOrBottom =
        Math.min(at[1], viewport.height - at[1]) <= Math.min(at[0], viewport.width - at[0]);
      const { left, top } = moveClear(
        {
          left: Math.max(4, Math.min(viewport.width - width - 4, at[0] - width / 2)),
          top: Math.max(4, Math.min(viewport.height - height - 4, at[1] - height / 2)),
          width,
          height,
        },
        frame.covered ?? [],
        isOnTopOrBottom ? "x" : "y",
        viewport,
        EDGE_LABEL_CLEARANCE_PX,
      );
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.roundRect(left, top, width, height, height / 2);
      ctx.fillStyle = theme.cardFill;
      ctx.fill();
      ctx.strokeStyle = related ? theme.accent : theme.cardBorderHover;
      ctx.stroke();
      ctx.fillStyle = theme.text;
      ctx.fillText(label, left + width / 2, top + height / 2, textWidth);
      frame.edgeLabels?.push({ node, left, top, width, height });
    }
  }

  ctx.globalAlpha = 1;
  ctx.textAlign = "left";
  ctx.fillStyle = theme.textMuted;
  if (hidden > 0 && omitted === 0) {
    // Never drop links silently: say that only the strongest are shown, and how to see the rest.
    ctx.fillText(
      `Showing the strongest ${arrows.maxQuiet} of ${total} links. Point at an item to see all of its links.`,
      12,
      viewport.height - 14,
    );
  }
  if (omitted > 0) {
    ctx.fillText(`+${omitted} more links not shown`, 12, viewport.height - 14);
  }
  ctx.lineWidth = 1;
  return { drawn, omitted };
}
