/**
 * Draws the arrows of one frame, on top of the cards.
 */
import type { Viewport } from "../core/camera";
import type { Emphasis, FramePlacements, LinkGroup, LinkTable } from "../core/links";
import type { MapLink } from "../core/types";
import type { Ctx2D, RenderCaches } from "./render";
import type { Theme } from "./theme";

/** Everything needed to draw the arrows of one frame. */
export interface LinkFrame {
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
}

/** The curve of one drawn arrow: start, control point and end, in CSS pixels. */
export interface ArrowShape {
  /** Key of the arrow in the group map. */
  key: number;
  x0: number;
  y0: number;
  cx: number;
  cy: number;
  x1: number;
  y1: number;
}

/** How close, in pixels, the pointer must be to an arrow to count as "on" it. */
export const ARROW_HIT_PX = 7;
const HIT_SAMPLES = 16;

/**
 * The arrow nearest to a point, if one is within {@link ARROW_HIT_PX}. Returns its key.
 * Each curve is checked as a chain of short straight pieces.
 */
export function arrowAt(shapes: readonly ArrowShape[], px: number, py: number): number | null {
  let best: number | null = null;
  let bestDistance = ARROW_HIT_PX;
  for (const shape of shapes) {
    let ax = shape.x0;
    let ay = shape.y0;
    for (let i = 1; i <= HIT_SAMPLES; i++) {
      const t = i / HIT_SAMPLES;
      const u = 1 - t;
      // A cubic curve whose two control points are the same point.
      const bx = u * u * u * shape.x0 + 3 * u * t * shape.cx + t * t * t * shape.x1;
      const by = u * u * u * shape.y0 + 3 * u * t * shape.cy + t * t * t * shape.y1;
      // Distance from the point to the piece from (ax, ay) to (bx, by).
      const dx = bx - ax;
      const dy = by - ay;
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
      ax = bx;
      ay = by;
    }
  }
  return best;
}

/** At most this many arrows are drawn in one frame; the rest is counted and reported. */
export const MAX_ARROWS = 600;
/** Strength of an ordinary arrow, and of an arrow that is not related to the focus. */
const QUIET_ALPHA = 0.45;
const DIMMED_ALPHA = 0.12;
/** How far the curve bows away from the straight line, as a share of its length. */
const BOW_FRACTION = 0.08;
const MIN_ARROW_LENGTH_PX = 6;
const MIN_CAPTION_LENGTH_PX = 90;
const CAPTION_FONT_PX = 11;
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

/**
 * Draws the arrows. Arrows related to the focus are drawn last, so they lie on top.
 * @returns How many arrows were drawn and how many were left out by the budget.
 */
export function drawLinks(
  ctx: Ctx2D,
  frame: LinkFrame,
  caches: RenderCaches,
): { drawn: number; omitted: number } {
  const { groups, placements, viewport, theme, emphasis } = frame;
  if (frame.shapes) frame.shapes.length = 0;
  if (groups.size === 0) return { drawn: 0, omitted: 0 };

  // Choose what to draw. Over the budget, the heaviest arrows win; related arrows always stay.
  let entries = [...groups.entries()];
  let omitted = 0;
  if (entries.length > MAX_ARROWS) {
    const isRelated = (key: number) => emphasis?.groups.has(key) ?? false;
    entries.sort(
      (a, b) => Number(isRelated(b[0])) - Number(isRelated(a[0])) || b[1].weight - a[1].weight,
    );
    omitted = entries.length - MAX_ARROWS;
    entries = entries.slice(0, MAX_ARROWS);
  }
  if (emphasis)
    entries.sort((a, b) => Number(emphasis.groups.has(a[0])) - Number(emphasis.groups.has(b[0])));

  ctx.setLineDash([]);
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  const font = `500 ${CAPTION_FONT_PX}px ${theme.font}`;
  ctx.font = font;
  const measure = (text: string): number => {
    const key = `${font}\n${text}`;
    let width = caches.textWidths.get(key);
    if (width === undefined) {
      width = ctx.measureText(text).width;
      caches.textWidths.set(key, width);
    }
    return width;
  };

  let drawn = 0;
  // Captions are drawn after all arrows, so that no arrow crosses a caption.
  const captions: Array<
    [text: string, x: number, y: number, width: number, alpha: number, related: boolean]
  > = [];
  for (const [key, group] of entries) {
    const a = group.from;
    const b = group.to;
    const ax = placements.left[a]! + placements.width[a]! / 2;
    const ay = placements.top[a]! + placements.height[a]! / 2;
    const bx = placements.left[b]! + placements.width[b]! / 2;
    const by = placements.top[b]! + placements.height[b]! / 2;
    let [x0, y0] = borderPoint(
      placements.left[a]!,
      placements.top[a]!,
      placements.width[a]!,
      placements.height[a]!,
      bx,
      by,
    );
    let [x1, y1] = borderPoint(
      placements.left[b]!,
      placements.top[b]!,
      placements.width[b]!,
      placements.height[b]!,
      ax,
      ay,
    );
    let startCut = false;
    let endCut = false;
    [x0, y0, startCut] = clipToView(x0, y0, x1, y1, viewport);
    [x1, y1, endCut] = clipToView(x1, y1, x0, y0, viewport);
    const length = Math.hypot(x1 - x0, y1 - y0);
    if (length < MIN_ARROW_LENGTH_PX) continue;

    const hovered = frame.hoveredGroup === key;
    const related = hovered || (emphasis?.groups.has(key) ?? false);
    const base = emphasis ? (related ? 1 : DIMMED_ALPHA) : QUIET_ALPHA;
    const color = related ? theme.accent : theme.link;
    const lineWidth = Math.min(4, 1 + Math.log2(group.count) * 0.6) + (hovered ? 1 : 0);
    // The curve bows to one side of its direction, so A→B and B→A do not lie on each other.
    const nx = -(y1 - y0) / length;
    const ny = (x1 - x0) / length;
    const cx = (x0 + x1) / 2 + nx * length * BOW_FRACTION;
    const cy = (y0 + y1) / 2 + ny * length * BOW_FRACTION;

    ctx.globalAlpha = group.strength * base;
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.bezierCurveTo(cx, cy, cx, cy, x1, y1);
    frame.shapes?.push({ key, x0, y0, cx, cy, x1, y1 });
    ctx.stroke();

    if (!endCut) {
      // The head points along the end of the curve, which comes from the control point.
      const hx = x1 - cx;
      const hy = y1 - cy;
      const hl = Math.hypot(hx, hy) || 1;
      const ux = hx / hl;
      const uy = hy / hl;
      const size = 6 + lineWidth * 1.5;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x1 - ux * size - uy * size * 0.45, y1 - uy * size + ux * size * 0.45);
      ctx.lineTo(x1 - ux * size + uy * size * 0.45, y1 - uy * size - ux * size * 0.45);
      ctx.closePath();
      ctx.fill();
    }
    drawn++;

    // The caption. Without a focus only merge counts are shown, to keep the overview calm.
    // The text label of a single link appears when the link belongs to the focus.
    if (length < MIN_CAPTION_LENGTH_PX || startCut || endCut) continue;
    if (emphasis && !related) continue;
    const single = frame.source[frame.links.original[group.firstLink]!];
    const caption = group.count > 1 ? `${group.count}` : related ? (single?.label ?? "") : "";
    if (caption === "") continue;
    const textWidth = Math.min(measure(caption), length * 0.6);
    captions.push([
      caption,
      0.125 * x0 + 0.75 * cx + 0.125 * x1,
      0.125 * y0 + 0.75 * cy + 0.125 * y1,
      textWidth,
      group.strength,
      related,
    ]);
  }

  ctx.lineWidth = 1;
  for (const [caption, mx, my, textWidth, alpha, related] of captions) {
    const pillWidth = textWidth + 12;
    const pillHeight = CAPTION_FONT_PX + 7;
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

  if (omitted > 0) {
    // Never drop links silently: say how many arrows are not shown.
    ctx.globalAlpha = 1;
    ctx.textAlign = "left";
    ctx.fillStyle = theme.textMuted;
    ctx.fillText(`+${omitted} more links not shown`, 12, viewport.height - 14);
  }
  ctx.globalAlpha = 1;
  ctx.lineWidth = 1;
  return { drawn, omitted };
}
