/**
 * The renderer: draws one frame of the map on a 2D canvas context.
 *
 * It receives the context as a parameter and never looks one up, so tests can pass a fake
 * that records the calls.
 */
import type { Camera, Viewport } from "../core/camera";
import { type DetailSettings, MIN_VISIBLE_ALPHA, walkDetail } from "../core/detail";
import { clamp, HEADER_FRACTION } from "../core/geometry";
import { kindOf } from "../core/kinds";
import type { LayoutTable } from "../core/layout/compute";
import type { Emphasis } from "../core/links";
import { truncateToWidth, wrapText } from "../core/text";
import { labelOf, type MapIndex } from "../core/tree";
import type { MarkShape, ResolvedKind } from "../core/types";
import { MIN_LABEL_PX } from "../core/visit";
import type { Theme } from "./theme";

/**
 * The part of the canvas API that drawing uses. `Pick<Type, Keys>` builds a new type from
 * the listed members of an existing one; a real canvas context satisfies it, and so does a
 * much smaller fake.
 */
export type Ctx2D = Pick<
  CanvasRenderingContext2D,
  | "setTransform"
  | "fillRect"
  | "beginPath"
  | "closePath"
  | "roundRect"
  | "rect"
  | "arc"
  | "moveTo"
  | "lineTo"
  | "bezierCurveTo"
  | "fill"
  | "stroke"
  | "fillText"
  | "measureText"
  | "setLineDash"
  | "fillStyle"
  | "strokeStyle"
  | "lineWidth"
  | "font"
  | "textAlign"
  | "textBaseline"
  | "globalAlpha"
>;

/** Everything needed to draw one frame. */
export interface Frame {
  index: MapIndex;
  layout: LayoutTable;
  kinds: Map<string, ResolvedKind>;
  camera: Camera;
  viewport: Viewport;
  /** Device pixels per CSS pixel. */
  dpr: number;
  theme: Theme;
  detail: DetailSettings;
  /** Index of the selected node, or null. It gets an accent border. */
  selected: number | null;
  /** Index of the node under the pointer, or null. It gets a stronger border. */
  hovered: number | null;
  /** Index of the node under the keyboard cursor, or null. It gets a dashed focus ring. */
  cursor?: number | null;
  /** What stays bright while a node is in focus, or null. Everything else is dimmed. */
  emphasis: Emphasis | null;
  /**
   * Which part of the picture to draw. Arrows should lie over the frames of open containers
   * but under the cards, so the element draws "frames", then the arrows, then "cards".
   * "all" (the default) draws everything in one go.
   */
  pass?: "all" | "frames" | "cards";
}

/** Caches that the caller keeps between frames. */
export interface RenderCaches {
  /** Text widths by "font\ntext". */
  textWidths: Map<string, number>;
  /** Wrapped summaries by "font\nwidth\ntext". */
  wrapped: Map<string, string[]>;
}

export function createRenderCaches(): RenderCaches {
  return { textWidths: new Map(), wrapped: new Map() };
}

/** The title has reached the header when the container is this open. */
const TITLE_MOVE_END = 0.5;
/** The summary has disappeared when the container is this open. */
const SUMMARY_FADE_END = 0.35;
/** Strength of a card that is not related to the node in focus. */
const DIMMED_NODE_ALPHA = 0.35;
/** From this openness on, a container counts as a frame and is drawn below the arrows. */
const FRAME_OPENNESS = 0.5;
const MAX_CORNER_RADIUS = 10;
const SELECTED_LINE_WIDTH = 2;
/** Distance of the keyboard focus ring from the card. */
const FOCUS_RING_GAP = 4;
const CORNER_RADIUS_FRACTION = 0.06;
/** A closed card's title: a share of the card width, within these pixel limits. */
const CLOSED_FONT_FRACTION = 0.085;
const CLOSED_FONT_RANGE = [10, 20] as const;
/** An open container's title: a share of the header band, within these pixel limits. */
const HEADER_FONT_FRACTION = 0.55;
const HEADER_FONT_RANGE = [10, 14] as const;
/** A card narrower than this shows no summary. */
const MIN_SUMMARY_PX = 170;
const SUMMARY_FONT_FRACTION = 0.045;
const SUMMARY_FONT_RANGE = [10, 13] as const;
const SUMMARY_MAX_LINES = 3;
const SUMMARY_LINE_HEIGHT = 1.35;
/** Wrap widths are rounded down to this step, so that zooming does not re-wrap every frame. */
const WRAP_WIDTH_STEP = 8;
/** The mark is this share of the font size, and this far from the text. */
const MARK_SIZE_FRACTION = 0.72;
const MARK_GAP_FRACTION = 0.5;
/** Font sizes are rounded to this step, so that few different fonts are measured. */
const FONT_STEP = 0.5;
/** A cache is emptied when it grows past this many entries. */
const MAX_CACHE_ENTRIES = 20_000;

function roundToStep(value: number): number {
  return Math.round(value / FONT_STEP) * FONT_STEP;
}

/** Progress of one stage of the opening: 0 before `from`, 1 after `to`, smooth in between. */
function stage(open: number, from: number, to: number): number {
  const t = clamp((open - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Linear blend: `a` at t = 0, `b` at t = 1. */
function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Draws the small shape that shows a node's kind. (x, y) is the top-left corner of its box. */
function drawMark(ctx: Ctx2D, shape: MarkShape, x: number, y: number, size: number): void {
  const half = size / 2;
  ctx.beginPath();
  if (shape === "square") {
    ctx.roundRect(x, y, size, size, size * 0.22);
  } else if (shape === "circle") {
    ctx.arc(x + half, y + half, half, 0, Math.PI * 2);
  } else if (shape === "diamond") {
    ctx.moveTo(x + half, y);
    ctx.lineTo(x + size, y + half);
    ctx.lineTo(x + half, y + size);
    ctx.lineTo(x, y + half);
    ctx.closePath();
  } else if (shape === "triangle") {
    ctx.moveTo(x + half, y);
    ctx.lineTo(x + size, y + size);
    ctx.lineTo(x, y + size);
    ctx.closePath();
  } else {
    // "bar": a flat rounded rectangle.
    ctx.roundRect(x, y + size * 0.28, size, size * 0.44, size * 0.2);
  }
  ctx.fill();
}

/**
 * Draws the whole frame: background, then every visible card from the outside in.
 *
 * A container is drawn as one card whose title moves: centred while the container is
 * closed, in the header band when it is open, and in between while it opens. Its children
 * are drawn on top with an alpha equal to the openness, so they fade in as the summary
 * fades out.
 *
 * @returns The number of nodes drawn.
 */
export function drawFrame(ctx: Ctx2D, frame: Frame, caches: RenderCaches): { drawn: number } {
  const {
    index,
    layout,
    kinds,
    camera,
    viewport,
    dpr,
    theme,
    detail,
    selected,
    hovered,
    emphasis,
  } = frame;
  const pass = frame.pass ?? "all";
  // From here on all coordinates are CSS pixels; the transform maps them to device pixels.
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.globalAlpha = 1;
  if (pass !== "cards") {
    ctx.fillStyle = theme.background;
    ctx.fillRect(0, 0, viewport.width, viewport.height);
  }
  ctx.lineWidth = 1;
  ctx.textBaseline = "middle";
  if (caches.textWidths.size > MAX_CACHE_ENTRIES) caches.textWidths.clear();
  if (caches.wrapped.size > MAX_CACHE_ENTRIES) caches.wrapped.clear();

  let currentFont = "";
  const setFont = (sizePx: number, weight: number) => {
    const font = `${weight} ${sizePx}px ${theme.font}`;
    if (font !== currentFont) {
      ctx.font = font;
      currentFont = font;
    }
  };
  /** Width of a string in the current font, measured once and then remembered. */
  const measure = (text: string): number => {
    const key = `${currentFont}\n${text}`;
    let width = caches.textWidths.get(key);
    if (width === undefined) {
      width = ctx.measureText(text).width;
      caches.textWidths.set(key, width);
    }
    return width;
  };

  let drawn = 0;
  // Depth of the bright node whose whole content is bright too, while the walk is inside it.
  let brightBelowDepth = Number.POSITIVE_INFINITY;
  walkDetail(
    index,
    layout,
    camera,
    viewport,
    detail,
    (ix, left, top, width, height, alpha, open) => {
      // Dimming: with a focus, only the related nodes and what is inside them keep full strength.
      let dim = 1;
      if (emphasis) {
        const depth = index.depth[ix]!;
        if (depth <= brightBelowDepth) brightBelowDepth = Number.POSITIVE_INFINITY;
        if (emphasis.whole.has(ix)) brightBelowDepth = Math.min(brightBelowDepth, depth);
        const bright = depth >= brightBelowDepth || emphasis.path.has(ix);
        if (!bright) dim = DIMMED_NODE_ALPHA;
      }
      const shown = alpha * dim;
      // A mostly open container is a frame; everything else is a card.
      const isFrame = open >= FRAME_OPENNESS;
      if (pass !== "all" && (pass === "frames") !== isFrame) return;
      drawn++;
      const node = index.nodes[ix]!;
      const isContainer = index.children[ix]!.length > 0;
      const kind = kindOf(kinds, node, isContainer);

      // The card itself.
      ctx.globalAlpha = shown;
      ctx.beginPath();
      ctx.roundRect(
        left,
        top,
        width,
        height,
        Math.min(MAX_CORNER_RADIUS, width * CORNER_RADIUS_FRACTION),
      );
      ctx.fillStyle = kind.surface === "tint" ? theme.tints[kind.tone] : theme.cardFill;
      ctx.fill();
      if (ix === selected) {
        ctx.strokeStyle = theme.accent;
        ctx.lineWidth = SELECTED_LINE_WIDTH;
        ctx.stroke();
        ctx.lineWidth = 1;
      } else {
        ctx.strokeStyle = ix === hovered ? theme.cardBorderHover : theme.cardBorder;
        ctx.stroke();
      }
      if (ix === frame.cursor) {
        // The keyboard focus ring: dashed, a little outside the card, so it is visible on any card.
        const gap = FOCUS_RING_GAP;
        ctx.beginPath();
        ctx.roundRect(left - gap, top - gap, width + 2 * gap, height + 2 * gap, MAX_CORNER_RADIUS);
        ctx.setLineDash([5, 3]);
        ctx.strokeStyle = theme.accent;
        ctx.lineWidth = SELECTED_LINE_WIDTH;
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.lineWidth = 1;
      }

      if (width < MIN_LABEL_PX) return;
      const padding = Math.max(6, width * 0.04);
      const headerHeight = height * HEADER_FRACTION;

      // The opening is staged so that texts never sit on top of each other: first the summary

      // fades and the title moves to the header, then the children appear.

      const titleMove = stage(open, 0, TITLE_MOVE_END);

      const summaryAlpha = shown * (1 - stage(open, 0, SUMMARY_FADE_END));
      let summaryLines: string[] = [];
      let summaryFont = 0;
      if (node.summary && width >= MIN_SUMMARY_PX && summaryAlpha >= MIN_VISIBLE_ALPHA) {
        summaryFont = roundToStep(clamp(width * SUMMARY_FONT_FRACTION, ...SUMMARY_FONT_RANGE));
        setFont(summaryFont, 400);
        const wrapWidth = Math.floor((width - 3 * padding) / WRAP_WIDTH_STEP) * WRAP_WIDTH_STEP;
        const key = `${currentFont}\n${wrapWidth}\n${node.summary}`;
        let lines = caches.wrapped.get(key);
        if (!lines) {
          lines = wrapText(node.summary, wrapWidth, SUMMARY_MAX_LINES, measure);
          caches.wrapped.set(key, lines);
        }
        summaryLines = lines;
      }
      const summaryHeight = summaryLines.length * summaryFont * SUMMARY_LINE_HEIGHT;

      // The title: one piece of text that moves from the centre to the header as the card opens.
      const closedFont = clamp(width * CLOSED_FONT_FRACTION, ...CLOSED_FONT_RANGE);
      const headerFont = clamp(headerHeight * HEADER_FONT_FRACTION, ...HEADER_FONT_RANGE);
      const fontSize = roundToStep(lerp(closedFont, headerFont, titleMove));
      setFont(fontSize, 500);
      const markSize = fontSize * MARK_SIZE_FRACTION;
      const markGap = fontSize * MARK_GAP_FRACTION;
      const label = truncateToWidth(
        labelOf(node),
        width - 2 * padding - markSize - markGap,
        measure,
      );
      if (label === "") return;
      const groupWidth = markSize + markGap + measure(label);
      const closedX = left + (width - groupWidth) / 2;
      const closedY =
        top + height / 2 - (summaryHeight > 0 ? (summaryHeight + fontSize * 0.4) / 2 : 0);
      const headerX = left + padding;
      const headerY = top + headerHeight / 2 + padding * 0.25;
      const titleX = lerp(closedX, headerX, titleMove);
      const titleY = lerp(closedY, headerY, titleMove);

      ctx.globalAlpha = shown;
      ctx.textAlign = "left";
      ctx.fillStyle = theme.tones[kind.tone];
      drawMark(ctx, kind.mark, titleX, titleY - markSize / 2, markSize);
      ctx.fillStyle = theme.text;
      ctx.fillText(label, titleX + markSize + markGap, titleY);

      if (summaryLines.length > 0) {
        setFont(summaryFont, 400);
        ctx.globalAlpha = summaryAlpha;
        ctx.textAlign = "center";
        ctx.fillStyle = theme.textMuted;
        const lineHeight = summaryFont * SUMMARY_LINE_HEIGHT;
        let y = closedY + fontSize * 0.7 + lineHeight / 2;
        for (const line of summaryLines) {
          ctx.fillText(line, left + width / 2, y);
          y += lineHeight;
        }
      }
    },
  );
  ctx.globalAlpha = 1;
  return { drawn };
}
