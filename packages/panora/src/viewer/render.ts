/**
 * The renderer: draws one frame of the map on a 2D canvas context.
 *
 * It receives the context as a parameter and never looks one up, so tests can pass a fake
 * that records the calls.
 */
import type { Camera, Viewport } from "../core/camera";
import { clamp, HEADER_FRACTION } from "../core/geometry";
import { kindOf } from "../core/kinds";
import type { LayoutTable } from "../core/layout/compute";
import { truncateToWidth } from "../core/text";
import { labelOf, type MapIndex } from "../core/tree";
import type { MarkShape, ResolvedKind } from "../core/types";
import { MIN_LABEL_PX, walkVisible } from "../core/visit";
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
  | "fill"
  | "stroke"
  | "fillText"
  | "measureText"
  | "fillStyle"
  | "strokeStyle"
  | "lineWidth"
  | "font"
  | "textAlign"
  | "textBaseline"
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
}

const MAX_CORNER_RADIUS = 10;
const CORNER_RADIUS_FRACTION = 0.06;
/** A header band lower than this shows no title. */
const MIN_HEADER_PX = 14;
const HEADER_FONT_FRACTION = 0.55;
const HEADER_FONT_RANGE = [10, 14] as const;
const LEAF_FONT_FRACTION = 0.09;
const LEAF_FONT_RANGE = [10, 16] as const;
/** The mark is this share of the font size, and this far from the text. */
const MARK_SIZE_FRACTION = 0.72;
const MARK_GAP_FRACTION = 0.5;
/** Font sizes are rounded to this step, so that few different fonts are measured. */
const FONT_STEP = 0.5;
/** The measurement cache is emptied when it grows past this many entries. */
const MAX_CACHED_WIDTHS = 20_000;

function fontFor(sizePx: number, theme: Theme): string {
  return `500 ${sizePx}px ${theme.font}`;
}

function roundToStep(value: number): number {
  return Math.round(value / FONT_STEP) * FONT_STEP;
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
 * @param textWidths Cache of text measurements, kept by the caller between frames.
 * @returns The number of nodes drawn.
 */
export function drawFrame(
  ctx: Ctx2D,
  frame: Frame,
  textWidths: Map<string, number>,
): { drawn: number } {
  const { index, layout, kinds, camera, viewport, dpr, theme } = frame;
  // From here on all coordinates are CSS pixels; the transform maps them to device pixels.
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = theme.background;
  ctx.fillRect(0, 0, viewport.width, viewport.height);
  ctx.lineWidth = 1;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  if (textWidths.size > MAX_CACHED_WIDTHS) textWidths.clear();

  let currentFont = "";
  const setFont = (font: string) => {
    if (font !== currentFont) {
      ctx.font = font;
      currentFont = font;
    }
  };
  /** Width of a string in the current font, measured once and then remembered. */
  const measure = (text: string): number => {
    const key = `${currentFont}\n${text}`;
    let width = textWidths.get(key);
    if (width === undefined) {
      width = ctx.measureText(text).width;
      textWidths.set(key, width);
    }
    return width;
  };

  let drawn = 0;
  walkVisible(index, layout, camera, viewport, (ix, left, top, width, height) => {
    drawn++;
    const node = index.nodes[ix]!;
    const isContainer = index.children[ix]!.length > 0;
    const kind = kindOf(kinds, node, isContainer);

    // The card itself.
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
    ctx.strokeStyle = theme.cardBorder;
    ctx.stroke();

    if (width < MIN_LABEL_PX) return undefined;

    // The label: in the header band for a container, in the middle for a leaf.
    const headerHeight = height * HEADER_FRACTION;
    if (isContainer && headerHeight < MIN_HEADER_PX) return undefined;
    const fontSize = roundToStep(
      isContainer
        ? clamp(headerHeight * HEADER_FONT_FRACTION, ...HEADER_FONT_RANGE)
        : clamp(width * LEAF_FONT_FRACTION, ...LEAF_FONT_RANGE),
    );
    setFont(fontFor(fontSize, theme));
    const padding = Math.max(6, width * 0.04);
    const markSize = fontSize * MARK_SIZE_FRACTION;
    const markGap = fontSize * MARK_GAP_FRACTION;
    const label = truncateToWidth(labelOf(node), width - 2 * padding - markSize - markGap, measure);
    if (label === "") return undefined;

    const groupWidth = markSize + markGap + measure(label);
    const startX = isContainer ? left + padding : left + (width - groupWidth) / 2;
    const middleY = isContainer ? top + headerHeight / 2 + padding * 0.25 : top + height / 2;
    ctx.fillStyle = theme.tones[kind.tone];
    drawMark(ctx, kind.mark, startX, middleY - markSize / 2, markSize);
    ctx.fillStyle = theme.text;
    ctx.fillText(label, startX + markSize + markGap, middleY);
    return undefined;
  });
  return { drawn };
}
