/**
 * The renderer: draws one frame of the map on a 2D canvas context.
 *
 * It receives the context as a parameter and never looks one up, so tests can pass a fake
 * that records the calls.
 */
import { type Camera, nodePlacement, type Viewport } from "../core/camera";
import { DEFAULT_CONFIG, type TextConfig } from "../core/config";
import {
  childVisibility,
  type DetailSettings,
  MIN_VISIBLE_ALPHA,
  walkDetail,
} from "../core/detail";
import { fileTypeOf } from "../core/filetypes";
import { clamp, HEADER_FRACTION, symbolBox } from "../core/geometry";
import { groundLevels } from "../core/ground";
import { kindOf, SYMBOL_SHAPES } from "../core/kinds";
import type { LayoutTable } from "../core/layout/compute";
import { laneBands, lanesOf } from "../core/layout/lanes";
import type { Emphasis } from "../core/links";
import { truncateToWidth, wrapText } from "../core/text";
import { labelOf, type MapIndex, ROOT } from "../core/tree";
import { initialsOf, ownerOf, statusOf } from "../core/status";
import type { MapNode, MarkShape, ResolvedKind } from "../core/types";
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
  | "ellipse"
  | "moveTo"
  | "lineTo"
  | "bezierCurveTo"
  | "arcTo"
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
  | "save"
  | "restore"
  | "clip"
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
  /** The text settings in force. The defaults are used when they are not given. */
  text?: TextConfig;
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
/** The frame of a plain container starts to fade at this openness and is gone at 1. */
const FRAME_FADE_FROM = 0.6;
/** What is left of the border of a fully open plain container. */
const OPEN_BORDER_ALPHA = 0.35;
/** From this openness on, a container counts as a frame and is drawn below the arrows. */
const FRAME_OPENNESS = 0.5;
const MAX_CORNER_RADIUS = 10;
const SELECTED_LINE_WIDTH = 2;
/** Corner radius of a "pill" card, as a share of its height. */
const PILL_RADIUS_FRACTION = 0.3;
/** Radius of the status dot beside a title, as a share of the title's text size. */
const STATUS_RADIUS_FRACTION = 0.22;
/** A card narrower than this shows no status dot: it is too small to carry one. */
const MIN_STATUS_CARD_PX = 8;
/** Text size of the owner's chip, as a share of the small text size. */
const OWNER_CHIP_FONT_FRACTION = 0.9;
/** Strength of the fill and of the border of a lane band, relative to its cards. */
const LANE_FILL_ALPHA = 0.45;
const LANE_BORDER_ALPHA = 0.7;
/** A lane's name is drawn when its title strip is at least this high. */
const MIN_LANE_TITLE_PX = 11;
/** Text size of a lane's name, as a share of the height of its title strip. */
const LANE_FONT_SHARE = 0.5;
/** The dash pattern of the border of a "dashed" card. */
const DASHED_BORDER = [5, 4];
/** Below this width a card shows no shape decoration (lid, folded corner). */
const MIN_DECORATION_PX = 28;
/** Text size of a file-type chip, as a share of the title size. */
const FILE_CHIP_FONT_FRACTION = 0.62;

/** Half the height of the lid of a cylinder card. */
function lidHeight(cardHeight: number): number {
  return Math.min(cardHeight * 0.06, 9);
}

/** Distance of the keyboard focus ring from the card. */
const FOCUS_RING_GAP = 4;
const CORNER_RADIUS_FRACTION = 0.06;
/** Title size as a share of the card width: larger on a plain card, which shows little else. */
const PLAIN_TITLE_FRACTION = 0.085;
const RICH_TITLE_FRACTION = 0.07;
/** An open container's title: a share of the header band, within these pixel limits. */
const HEADER_FONT_FRACTION = 0.55;
/** Size of all secondary text (subtitle, summary, list, footer) relative to the title. */
const SMALL_TEXT_FRACTION = 0.62;
const LINE_HEIGHT = 1.4;
/** Card widths from which the subtitle and footer, the summary, and the preview list appear. */
const MIN_SUBTITLE_PX = 110;
const MIN_SUMMARY_PX = 170;
const MIN_PREVIEW_PX = 150;
/** The footer appears when the card is at least this many title sizes high. */
const MIN_FOOTER_HEIGHT_FACTOR = 4.2;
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
  } else if (shape === "person") {
    // A head and the line of the shoulders.
    ctx.arc(x + half, y + size * 0.27, size * 0.24, 0, Math.PI * 2);
    ctx.moveTo(x, y + size);
    ctx.ellipse(x + half, y + size, half, size * 0.46, 0, Math.PI, Math.PI * 2);
    ctx.closePath();
  } else if (shape === "ring") {
    // A dot inside a circle. The space between them stays empty ("evenodd").
    ctx.arc(x + half, y + half, half, 0, Math.PI * 2);
    ctx.moveTo(x + half + half * 0.72, y + half);
    ctx.arc(x + half, y + half, half * 0.72, 0, Math.PI * 2, true);
    ctx.moveTo(x + half + half * 0.42, y + half);
    ctx.arc(x + half, y + half, half * 0.42, 0, Math.PI * 2);
  } else {
    // "bar": a flat rounded rectangle.
    ctx.roundRect(x, y + size * 0.28, size, size * 0.44, size * 0.2);
  }
  ctx.fill();
}

/** Below this size on screen, a symbol's label is left out: it would not be readable. */
const MIN_SYMBOL_LABEL_PX = 40;

/**
 * Draws a pseudo-state of a state machine as its symbol, in the middle of the node's place:
 * a filled dot (start), a ring with a dot (end), or a diamond (choice) with its label inside.
 * The symbol takes the colour of text, as in the usual notation; a selected one takes the
 * accent, a hovered one the border of a hovered card.
 */
function drawSymbol(
  ctx: Ctx2D,
  shape: string,
  label: string,
  box: [number, number, number, number],
  state: { selected: boolean; hovered: boolean; theme: Theme; font: (size: number) => void },
): void {
  const [x, y, side] = box;
  const { theme } = state;
  const ink = state.selected ? theme.accent : state.hovered ? theme.cardBorderHover : theme.text;
  const half = side / 2;
  const cx = x + half;
  const cy = y + half;
  ctx.beginPath();
  if (shape === "dot") {
    ctx.arc(cx, cy, half, 0, Math.PI * 2);
    ctx.fillStyle = ink;
    ctx.fill();
    return;
  }
  if (shape === "ring") {
    ctx.arc(cx, cy, half, 0, Math.PI * 2);
    ctx.fillStyle = theme.cardFill;
    ctx.fill();
    ctx.lineWidth = Math.max(1, side * 0.08);
    ctx.strokeStyle = ink;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, half * 0.55, 0, Math.PI * 2);
    ctx.fillStyle = ink;
    ctx.fill();
    ctx.lineWidth = 1;
    return;
  }
  // A diamond: a choice, with its question inside when there is room.
  ctx.moveTo(cx, y);
  ctx.lineTo(x + side, cy);
  ctx.lineTo(cx, y + side);
  ctx.lineTo(x, cy);
  ctx.closePath();
  ctx.fillStyle = theme.cardFill;
  ctx.fill();
  ctx.lineWidth = state.selected ? 2 : 1;
  ctx.strokeStyle = state.selected ? theme.accent : ink;
  ctx.stroke();
  ctx.lineWidth = 1;
  if (side < MIN_SYMBOL_LABEL_PX || label === "") return;
  const size = clamp(side * 0.14, 9, 16);
  state.font(size);
  const text = truncateToWidth(label, side * 0.62, (part) => ctx.measureText(part).width);
  if (text === "") return;
  ctx.textAlign = "center";
  ctx.fillStyle = theme.text;
  ctx.fillText(text, cx, cy);
}

/** Half the size of a dot, the arm of a cross and the width of a grid line, in pixels. */
const GROUND_DOT_PX = 2;
const GROUND_CROSS_ARM_PX = 3;
const GROUND_LINE_PX = 1;
/** A level with more marks than this is left out: it would be noise, and slow to draw. */
const MAX_GROUND_MARKS = 12_000;

/** A rounded rectangle on screen that the ground texture is drawn into. */
interface GroundRegion {
  left: number;
  top: number;
  width: number;
  height: number;
  radius: number;
}

/**
 * Draws the ground texture. Every mark is placed on whole device pixels, so that dots and
 * lines stay sharp while the view moves.
 *
 * Without a region it covers the whole view, over the plain background. With a region it is
 * drawn only inside it, with the given strength: an open tinted area covers the ground, and
 * gets the same marks over its tint, so the texture runs on without a gap. The marks are
 * fixed to the map in both cases, so they line up across the border of the area.
 */
function drawGround(ctx: Ctx2D, frame: Frame, region?: GroundRegion, strength = 1): void {
  const { theme, viewport, dpr } = frame;
  if (theme.ground === "none") return;
  // The part of the view to fill with marks.
  const x0 = Math.max(0, region?.left ?? 0);
  const y0 = Math.max(0, region?.top ?? 0);
  const x1 = Math.min(viewport.width, region ? region.left + region.width : viewport.width);
  const y1 = Math.min(viewport.height, region ? region.top + region.height : viewport.height);
  if (x1 <= x0 || y1 <= y0) return;
  const root = nodePlacement(frame.camera, frame.index, frame.layout, ROOT);
  const snap = (value: number) => Math.round(value * dpr) / dpr;
  if (region) {
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(region.left, region.top, region.width, region.height, region.radius);
    ctx.clip();
  }
  ctx.fillStyle = theme.groundColor;
  for (const level of groundLevels(root.left, root.top, root.width, theme.groundSize)) {
    if (level.strength * strength < MIN_VISIBLE_ALPHA) continue;
    // The first mark at or after the start of the part, in each direction.
    const firstX = level.offsetX + Math.ceil((x0 - level.offsetX) / level.spacing) * level.spacing;
    const firstY = level.offsetY + Math.ceil((y0 - level.offsetY) / level.spacing) * level.spacing;
    const columns = Math.ceil((x1 - firstX) / level.spacing);
    const rows = Math.ceil((y1 - firstY) / level.spacing);
    const marks = theme.ground === "grid" ? columns + rows : columns * rows;
    if (marks > MAX_GROUND_MARKS) continue;
    ctx.globalAlpha = level.strength * strength;
    // All marks of a level go into one path, which is filled once.
    ctx.beginPath();
    for (let column = 0; column < columns; column++) {
      const x = snap(firstX + column * level.spacing);
      if (theme.ground === "grid") {
        ctx.rect(x, y0, GROUND_LINE_PX, y1 - y0);
        continue;
      }
      for (let row = 0; row < rows; row++) {
        const y = snap(firstY + row * level.spacing);
        if (theme.ground === "dots") {
          ctx.rect(x - GROUND_DOT_PX / 2, y - GROUND_DOT_PX / 2, GROUND_DOT_PX, GROUND_DOT_PX);
        } else {
          ctx.rect(x - GROUND_CROSS_ARM_PX, y, 2 * GROUND_CROSS_ARM_PX + 1, GROUND_LINE_PX);
          ctx.rect(x, y - GROUND_CROSS_ARM_PX, GROUND_LINE_PX, 2 * GROUND_CROSS_ARM_PX + 1);
        }
      }
    }
    if (theme.ground === "grid") {
      for (let row = 0; row < rows; row++) {
        ctx.rect(x0, snap(firstY + row * level.spacing), x1 - x0, GROUND_LINE_PX);
      }
    }
    ctx.fill();
  }
  if (region) ctx.restore();
  ctx.globalAlpha = 1;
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
  const textSizes = frame.text ?? DEFAULT_CONFIG.text;
  // From here on all coordinates are CSS pixels; the transform maps them to device pixels.
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.globalAlpha = 1;
  if (pass !== "cards") {
    ctx.fillStyle = theme.background;
    ctx.fillRect(0, 0, viewport.width, viewport.height);
    drawGround(ctx, frame);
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

  /** Wrapped lines of a text for a width, remembered between frames. */
  const wrapped = (text: string, width: number, maxLines: number): string[] => {
    const step = Math.floor(width / WRAP_WIDTH_STEP) * WRAP_WIDTH_STEP;
    const key = `${currentFont}\n${step}\n${maxLines}\n${text}`;
    let lines = caches.wrapped.get(key);
    if (!lines) {
      lines = wrapText(text, step, maxLines, measure);
      caches.wrapped.set(key, lines);
    }
    return lines;
  };

  /**
   * Draws what is written on a card. Text sizes follow the card's width between limits, so
   * a larger card shows larger text and, as more room appears, more kinds of content:
   *
   *   title (always)  →  badge, subtitle  →  footer and bar  →  summary  →  list of inner items
   *
   * A plain card (only a title and maybe a summary) is centred. A card with more data, and
   * every container, is laid out from the top like a small form. While a container opens,
   * everything except the title fades out and the title moves into the header band.
   */
  function drawCardContent(
    ix: number,
    left: number,
    top: number,
    width: number,
    height: number,
    shown: number,
    open: number,
    kind: ResolvedKind,
  ): void {
    const node = index.nodes[ix]!;
    const children = index.children[ix]!;
    const isContainer = children.length > 0;
    const padding = Math.max(6, width * 0.05);
    const inner = width - 2 * padding;
    const headerHeight = height * HEADER_FRACTION;
    const titleMove = stage(open, 0, TITLE_MOVE_END);
    const bodyAlpha = shown * (1 - stage(open, 0, SUMMARY_FADE_END));
    const showBody = bodyAlpha >= MIN_VISIBLE_ALPHA;
    const owner = ownerOf(node);
    const status = statusOf(node);
    const isRich =
      isContainer ||
      node.subtitle !== undefined ||
      node.badge !== undefined ||
      node.bar !== undefined ||
      node.stats !== undefined ||
      node.fields !== undefined ||
      owner !== null ||
      kind.shape === "table";
    // What a shape adds to a card belongs to the closed card: it fades while a container opens.
    const shapeAlpha = shown * (1 - titleMove);
    // A cylinder has a lid line at the top; the content starts below it.
    const lid = kind.shape === "cylinder" ? lidHeight(height) * 2 : 0;

    // ---- Title (with the kind mark, and the badge at the right) ----
    const closedFont = clamp(
      width * (isRich ? RICH_TITLE_FRACTION : PLAIN_TITLE_FRACTION),
      textSizes.titleMin,
      textSizes.titleMax,
    );
    const headerFont = clamp(
      headerHeight * HEADER_FONT_FRACTION,
      textSizes.headerMin,
      textSizes.headerMax,
    );
    const titleFont = roundToStep(lerp(closedFont, headerFont, titleMove));
    const small = roundToStep(
      clamp(closedFont * SMALL_TEXT_FRACTION, textSizes.smallMin, textSizes.smallMax),
    );

    let badgeWidth = 0;
    if (isRich && node.badge && showBody) {
      setFont(roundToStep(closedFont * 0.85), 600);
      badgeWidth = Math.min(measure(node.badge), inner * 0.4);
    }
    // A file shows a chip with its type ("TS", "SQL") in place of the kind mark.
    const fileType = kind.shape === "document" ? fileTypeOf(node) : null;
    const chipFont = roundToStep(titleFont * FILE_CHIP_FONT_FRACTION);
    let chipWidth = 0;
    if (fileType) {
      setFont(chipFont, 700);
      chipWidth = measure(fileType.label) + chipFont * 0.7;
    }
    setFont(titleFont, 500);
    const markSize = titleFont * MARK_SIZE_FRACTION;
    const markWidth = fileType ? chipWidth : markSize;
    const markGap = titleFont * MARK_GAP_FRACTION;
    // The status dot stands right after the title, on the title's line.
    const statusRadius = status ? titleFont * STATUS_RADIUS_FRACTION : 0;
    const statusRoom = status ? markGap + statusRadius * 2 : 0;
    const titleRoom =
      inner - markWidth - markGap - statusRoom - (badgeWidth > 0 ? badgeWidth + markGap : 0);
    const label = truncateToWidth(labelOf(node), titleRoom, measure);
    if (label === "") {
      // No room for the title: the status is still shown, in the middle of the card.
      drawLoneStatus(node, left, top, width, height, shown);
      return;
    }
    const labelWidth = measure(label);
    const groupWidth = markWidth + markGap + labelWidth + statusRoom;

    // Summary lines are needed before the title is placed, because a plain card centres both.
    const summaryFont = small;
    let summaryLines: string[] = [];
    if (node.summary && showBody && width >= MIN_SUMMARY_PX) {
      setFont(summaryFont, 400);
      summaryLines = wrapped(
        node.summary,
        inner,
        isRich ? Math.min(2, textSizes.summaryLines) : textSizes.summaryLines,
      );
      setFont(titleFont, 500);
    }
    const summaryHeight = summaryLines.length * summaryFont * LINE_HEIGHT;

    const headerX = left + Math.max(6, width * 0.04);
    const headerY = top + headerHeight / 2 + padding * 0.2;
    const closedX = isRich ? left + padding : left + (width - groupWidth) / 2;
    const closedY = isRich
      ? top + padding + closedFont / 2 + lid * 0.6
      : top +
        lid * 0.4 +
        height / 2 -
        (summaryHeight > 0 ? (summaryHeight + closedFont * 0.4) / 2 : 0);
    const titleX = lerp(closedX, headerX, titleMove);
    const titleY = lerp(closedY, headerY, titleMove);

    // A table has a header band behind its title, like the header row of a table.
    const bandBottom = closedY + closedFont * 0.5 + padding * 0.55;
    if (kind.shape === "table" && shapeAlpha >= MIN_VISIBLE_ALPHA) {
      const radius = Math.min(MAX_CORNER_RADIUS, width * CORNER_RADIUS_FRACTION);
      ctx.globalAlpha = shapeAlpha;
      ctx.fillStyle = theme.tints[kind.tone];
      ctx.beginPath();
      ctx.roundRect(left + 1, top + 1, width - 2, bandBottom - top - 1, [radius, radius, 0, 0]);
      ctx.fill();
    }

    ctx.globalAlpha = shown;
    ctx.textAlign = "left";
    ctx.fillStyle = theme.tones[fileType ? fileType.tone : kind.tone];
    if (fileType) {
      const chipHeight = chipFont * 1.5;
      ctx.beginPath();
      ctx.roundRect(titleX, titleY - chipHeight / 2, chipWidth, chipHeight, chipHeight * 0.25);
      ctx.fill();
      setFont(chipFont, 700);
      ctx.textAlign = "center";
      ctx.fillStyle = theme.cardFill;
      ctx.fillText(fileType.label, titleX + chipWidth / 2, titleY);
      ctx.textAlign = "left";
      setFont(titleFont, 500);
    } else {
      drawMark(ctx, kind.mark, titleX, titleY - markSize / 2, markSize);
    }
    ctx.fillStyle = theme.text;
    ctx.fillText(label, titleX + markWidth + markGap, titleY);
    if (status) {
      const dotX = titleX + markWidth + markGap + labelWidth + markGap + statusRadius;
      ctx.fillStyle = theme.status[status];
      ctx.beginPath();
      ctx.arc(dotX, titleY, statusRadius, 0, Math.PI * 2);
      ctx.fill();
    }

    if (!showBody) return;
    ctx.globalAlpha = bodyAlpha;

    if (!isRich) {
      // A plain card: the summary is centred under the title.
      if (summaryLines.length === 0) return;
      setFont(summaryFont, 400);
      ctx.textAlign = "center";
      ctx.fillStyle = theme.textMuted;
      let y = closedY + closedFont * 0.7 + (summaryFont * LINE_HEIGHT) / 2;
      for (const line of summaryLines) {
        ctx.fillText(line, left + width / 2, y);
        y += summaryFont * LINE_HEIGHT;
      }
      return;
    }

    // ---- Badge, at the right of the title ----
    if (badgeWidth > 0 && node.badge) {
      setFont(roundToStep(closedFont * 0.85), 600);
      ctx.textAlign = "right";
      ctx.fillStyle = node.badgeTone ? theme.tones[node.badgeTone] : theme.textMuted;
      ctx.fillText(node.badge, left + width - padding, closedY, badgeWidth);
    }

    // `cursor` is the vertical position below which the next piece of content goes.
    let cursor = closedY + closedFont * 0.75;
    if (kind.shape === "table") cursor = Math.max(cursor, bandBottom + small * 0.35);
    const lineHeight = small * LINE_HEIGHT;

    // ---- Subtitle ----
    if (node.subtitle && width >= MIN_SUBTITLE_PX) {
      setFont(small, 400);
      ctx.textAlign = "left";
      ctx.fillStyle = theme.textMuted;
      const subtitle = truncateToWidth(node.subtitle, inner, measure);
      if (subtitle !== "") {
        ctx.fillText(subtitle, left + padding, cursor + lineHeight / 2);
        cursor += lineHeight;
      }
    }

    // ---- Footer and bar, anchored to the bottom ----
    let floor = top + height - padding; // the lowest position content above the footer may reach
    const hasFooterRoom =
      height >= closedFont * MIN_FOOTER_HEIGHT_FACTOR && width >= MIN_SUBTITLE_PX;
    if (hasFooterRoom) {
      setFont(small, 400);
      const footerY = top + height - padding - small / 2;
      const count = isContainer
        ? children.length === 1
          ? "1 item"
          : `${children.length} items`
        : "";
      const countWidth = count === "" ? 0 : measure(count);
      // The owner's chip stands first in the footer: a small rounded box with initials.
      let chipRoom = 0;
      if (owner) {
        const initials = initialsOf(owner);
        const chipFont = roundToStep(small * OWNER_CHIP_FONT_FRACTION);
        setFont(chipFont, 600);
        const chipWidth = measure(initials) + chipFont;
        const chipHeight = chipFont * 1.6;
        ctx.beginPath();
        ctx.roundRect(
          left + padding,
          footerY - chipHeight / 2,
          chipWidth,
          chipHeight,
          chipHeight / 2,
        );
        ctx.fillStyle = theme.tints.gray;
        ctx.fill();
        ctx.strokeStyle = theme.cardBorder;
        ctx.stroke();
        ctx.textAlign = "center";
        ctx.fillStyle = theme.text;
        ctx.fillText(initials, left + padding + chipWidth / 2, footerY);
        chipRoom = chipWidth + small * 0.6;
        setFont(small, 400);
      }
      const stats = (node.stats ?? []).map((stat) => `${stat.label} ${stat.value}`).join("  ·  ");
      const statsText = truncateToWidth(
        stats,
        inner - chipRoom - countWidth - (countWidth > 0 ? small : 0),
        measure,
      );
      if (statsText !== "" || count !== "" || owner) {
        ctx.fillStyle = theme.textMuted;
        if (statsText !== "") {
          ctx.textAlign = "left";
          ctx.fillText(statsText, left + padding + chipRoom, footerY);
        }
        if (count !== "") {
          ctx.textAlign = "right";
          ctx.fillText(count, left + width - padding, footerY);
        }
        floor = footerY - small * 0.9;
      }
      const parts = node.bar ?? [];
      let total = 0;
      for (const part of parts) total += part.value;
      if (total > 0) {
        const barHeight = Math.max(3, small * 0.42);
        const barTop = floor - barHeight;
        let x = left + padding;
        for (const part of parts) {
          const partWidth = (part.value / total) * inner;
          ctx.fillStyle = theme.tones[part.tone ?? "gray"];
          ctx.fillRect(x, barTop, Math.max(0, partWidth - 1), barHeight);
          x += partWidth;
        }
        floor = barTop - small * 0.5;
      }
    }

    // ---- Summary ----
    if (summaryLines.length > 0 && cursor + summaryHeight <= floor) {
      setFont(summaryFont, 400);
      ctx.textAlign = "left";
      ctx.fillStyle = theme.textMuted;
      for (const line of summaryLines) {
        ctx.fillText(line, left + padding, cursor + lineHeight / 2);
        cursor += lineHeight;
      }
    }

    // ---- The fields of an item without children: name at the left, type at the right ----
    const fields = isContainer ? [] : (node.fields ?? []);
    if (fields.length > 0 && width >= MIN_PREVIEW_PX) {
      cursor += small * 0.2;
      const rows = Math.floor((floor - cursor) / lineHeight);
      if (rows < 1) return;
      const listed = fields.length <= rows ? fields.length : rows - 1;
      setFont(small, 400);
      for (let i = 0; i < listed; i++) {
        const field = fields[i]!;
        const y = cursor + lineHeight / 2;
        const type = truncateToWidth(field.type ?? "", inner * 0.45, measure);
        const typeWidth = type === "" ? 0 : measure(type) + small * 0.6;
        ctx.textAlign = "left";
        ctx.fillStyle = theme.text;
        ctx.fillText(truncateToWidth(field.name, inner - typeWidth, measure), left + padding, y);
        if (type !== "") {
          ctx.textAlign = "right";
          ctx.fillStyle = theme.textMuted;
          ctx.fillText(type, left + width - padding, y);
        }
        cursor += lineHeight;
      }
      if (listed < fields.length) {
        ctx.textAlign = "left";
        ctx.fillStyle = theme.textMuted;
        ctx.fillText(`+${fields.length - listed} more`, left + padding, cursor + lineHeight / 2);
      }
      return;
    }

    // ---- A preview of the inner items: the first few, then "+N more" ----
    if (!isContainer || width < MIN_PREVIEW_PX) return;
    cursor += small * 0.35;
    const rows = Math.floor((floor - cursor) / lineHeight);
    if (rows < 2) return;
    const listed = children.length <= rows ? children.length : rows - 1;
    setFont(small, 400);
    const dot = small * 0.5;
    for (let i = 0; i < listed; i++) {
      const child = children[i]!;
      const childNode = index.nodes[child]!;
      const inside = index.children[child]!.length;
      const y = cursor + lineHeight / 2;
      const number = inside > 0 ? String(inside) : "";
      const numberWidth = number === "" ? 0 : measure(number) + small * 0.6;
      ctx.fillStyle = theme.tones[kindOf(kinds, childNode, inside > 0).tone];
      ctx.beginPath();
      ctx.arc(left + padding + dot / 2, y, dot / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.textAlign = "left";
      ctx.fillStyle = theme.text;
      const name = truncateToWidth(labelOf(childNode), inner - dot * 2 - numberWidth, measure);
      ctx.fillText(name, left + padding + dot * 2, y);
      if (number !== "") {
        ctx.textAlign = "right";
        ctx.fillStyle = theme.textMuted;
        ctx.fillText(number, left + width - padding, y);
      }
      cursor += lineHeight;
    }
    if (listed < children.length) {
      ctx.textAlign = "left";
      ctx.fillStyle = theme.textMuted;
      ctx.fillText(`+${children.length - listed} more`, left + padding, cursor + lineHeight / 2);
    }
  }

  /** Draws the status of a card that shows no title: one dot in the middle of the card. */
  function drawLoneStatus(
    node: MapNode,
    left: number,
    top: number,
    width: number,
    height: number,
    shown: number,
  ): void {
    const status = statusOf(node);
    if (!status || width < MIN_STATUS_CARD_PX) return;
    const radius = clamp(Math.min(width, height) * 0.16, 1.5, 6);
    ctx.globalAlpha = shown;
    ctx.fillStyle = theme.status[status];
    ctx.beginPath();
    ctx.arc(left + width / 2, top + height / 2, radius, 0, Math.PI * 2);
    ctx.fill();
  }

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

      // A pseudo-state of a state machine is a symbol, not a card.
      if (!isContainer && SYMBOL_SHAPES.has(kind.shape)) {
        ctx.globalAlpha = shown;
        drawSymbol(
          ctx,
          kind.shape,
          labelOf(node),
          symbolBox(kind.shape, left, top, width, height),
          {
            selected: ix === selected,
            hovered: ix === hovered,
            theme,
            font: (size) => setFont(size, 500),
          },
        );
        return;
      }

      // The card itself.
      ctx.globalAlpha = shown;
      ctx.beginPath();
      const plainRadius = Math.min(MAX_CORNER_RADIUS, width * CORNER_RADIUS_FRACTION);
      // What a shape adds is at full strength on a closed card and gone on an open frame.
      const closedShare = 1 - stage(open, 0, TITLE_MOVE_END);
      // A pill has strongly rounded corners while it is closed.
      const radius =
        kind.shape === "pill"
          ? lerp(plainRadius, height * PILL_RADIUS_FRACTION, closedShare)
          : plainRadius;
      ctx.roundRect(left, top, width, height, radius);
      // Once a container is fully open its inner cards stand for it, and its own frame only
      // adds clutter: the frame of a plain card fades away. A tinted area keeps its background,
      // because the tint itself carries meaning.
      const frameFade = kind.surface === "tint" ? 0 : stage(open, FRAME_FADE_FROM, 1);
      ctx.fillStyle = kind.surface === "tint" ? theme.tints[kind.tone] : theme.cardFill;
      ctx.globalAlpha = shown * (1 - frameFade);
      ctx.fill();
      // The tint of an open area covers the ground texture. The texture comes back over the
      // tint while the area opens, as it comes back through the fading frame of a plain one.
      const textureStrength = kind.surface === "tint" ? shown * stage(open, FRAME_FADE_FROM, 1) : 0;
      if (textureStrength >= MIN_VISIBLE_ALPHA) {
        drawGround(ctx, frame, { left, top, width, height, radius }, textureStrength);
        // The texture used the path; the border below needs the card's outline again.
        ctx.beginPath();
        ctx.roundRect(left, top, width, height, radius);
      }
      ctx.globalAlpha = shown * (1 - frameFade * (1 - OPEN_BORDER_ALPHA));
      // Something outside the system has a dashed border.
      if (kind.shape === "dashed") ctx.setLineDash(DASHED_BORDER);
      if (ix === selected) {
        ctx.strokeStyle = theme.accent;
        ctx.lineWidth = SELECTED_LINE_WIDTH;
        ctx.stroke();
        ctx.lineWidth = 1;
      } else {
        ctx.strokeStyle = ix === hovered ? theme.cardBorderHover : theme.cardBorder;
        ctx.stroke();
      }
      if (kind.shape === "dashed") ctx.setLineDash([]);
      const decorationAlpha = shown * closedShare;
      if (decorationAlpha >= MIN_VISIBLE_ALPHA && width >= MIN_DECORATION_PX) {
        ctx.globalAlpha = decorationAlpha;
        ctx.strokeStyle = ix === selected ? theme.accent : theme.cardBorder;
        if (kind.shape === "cylinder") {
          // The lid of a cylinder: the front half of an ellipse just below the top edge.
          const ry = lidHeight(height);
          ctx.beginPath();
          ctx.ellipse(left + width / 2, top + ry, width / 2 - radius * 0.3, ry, 0, 0, Math.PI);
          ctx.stroke();
        } else if (kind.shape === "document") {
          // The folded corner of a sheet of paper, at the top right.
          const fold = Math.min(width * 0.09, 16);
          ctx.beginPath();
          ctx.moveTo(left + width - fold, top);
          ctx.lineTo(left + width - fold, top + fold);
          ctx.lineTo(left + width, top + fold);
          ctx.stroke();
        }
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

      // The lanes of an open container: a band behind the cards of each lane, with its name.
      const laneAlpha = shown * childVisibility(open);
      const lanes = isContainer && laneAlpha >= MIN_VISIBLE_ALPHA ? lanesOf(index, ix) : null;
      if (lanes) {
        const cards = index.children[ix]!.map((child) => ({
          x: left + layout.rects[child * 4]! * width,
          y: top + layout.rects[child * 4 + 1]! * height,
          w: layout.rects[child * 4 + 2]! * width,
          h: layout.rects[child * 4 + 3]! * height,
        }));
        for (const band of laneBands(cards, lanes.laneOfChild, lanes.names, lanes.columns)) {
          // Children without a lane get no band: there is nothing to name.
          if (band.name === "" || band.w < MIN_DECORATION_PX) continue;
          ctx.beginPath();
          ctx.roundRect(band.x, band.y, band.w, band.h, Math.min(MAX_CORNER_RADIUS, band.w * 0.04));
          ctx.globalAlpha = laneAlpha * LANE_FILL_ALPHA;
          ctx.fillStyle = theme.tints.gray;
          ctx.fill();
          ctx.globalAlpha = laneAlpha * LANE_BORDER_ALPHA;
          ctx.strokeStyle = theme.cardBorder;
          ctx.stroke();
          if (band.titleHeight < MIN_LANE_TITLE_PX) continue;
          const font = roundToStep(
            clamp(band.titleHeight * LANE_FONT_SHARE, textSizes.smallMin, textSizes.headerMax),
          );
          setFont(font, 600);
          const inset = band.titleHeight * 0.4;
          const name = truncateToWidth(band.name, band.w - 2 * inset, measure);
          if (name === "") continue;
          ctx.globalAlpha = laneAlpha;
          ctx.textAlign = "left";
          ctx.fillStyle = theme.textMuted;
          ctx.fillText(name, band.x + inset, band.y + band.titleHeight / 2);
        }
      }

      if (width < MIN_LABEL_PX) {
        // Too small for any text. The status can still be read as a coloured dot.
        drawLoneStatus(node, left, top, width, height, shown);
        return;
      }
      drawCardContent(ix, left, top, width, height, shown, open, kind);
    },
  );
  ctx.globalAlpha = 1;
  return { drawn };
}
