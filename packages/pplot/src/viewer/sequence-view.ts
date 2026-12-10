/**
 * Draws a sequence (see `core/sequence.ts`) as an SVG picture: one column per participant,
 * time from the top to the bottom, one arrow per call or return.
 *
 * The picture is built through `SvgNode`: real DOM elements in the viewer, or `SvgText`
 * nodes that give the markup of a file (`sequence-export.ts`). Every text from the map is
 * set with `textContent`. Nothing is ever parsed as markup.
 */
import type { SequenceConfig } from "../core/config";
import { linkCaption } from "../core/conditions";
import { kindOf } from "../core/kinds";
import type { Sequence, SequenceBlock } from "../core/sequence";
import { truncateToWidth } from "../core/text";
import { labelOf, type MapIndex, ROOT } from "../core/tree";
import type { MapLink, ResolvedKind } from "../core/types";
import type { SvgNode } from "./svg-text";
import type { Theme } from "./theme";

/** The namespace of SVG elements, for `document.createElementNS`. */
export const SVG_NS = "http://www.w3.org/2000/svg";
/** Space around the picture, and the height of a participant's box. */
const MARGIN_PX = 24;
const HEAD_HEIGHT_PX = 44;
/** Height of the label line of a group box, above the participants. */
const GROUP_LABEL_PX = 24;
/** Space between a group box and the edge of its outer columns. */
const GROUP_INSET_PX = 3;
/** Space between the participant boxes and the first row. */
const FIRST_ROW_GAP_PX = 18;
/** Gap between two participant boxes, as a share of the column width. */
const HEAD_GAP_SHARE = 0.12;
/** Width of the loop of a call inside one participant. */
const SELF_LOOP_PX = 34;
/** Width of an activation bar, the shift of a bar inside another, and how far a bar reaches past its rows. */
const BAR_WIDTH_PX = 10;
const BAR_SHIFT_PX = 5;
const BAR_OVERHANG_PX = 6;
/** Room above the first row of a block (for its name), above a branch, and below a block. */
const BLOCK_TOP_PX = 24;
const BRANCH_TOP_PX = 20;
const BLOCK_BOTTOM_PX = 8;
/** Space between a block's frame and the columns at its sides, and the extra inset per level. */
const BLOCK_INSET_PX = 8;
const BLOCK_NEST_PX = 7;
const FONT_PX = 12;
/** Estimated width of one character, as a share of the font size. Used only to cut long text. */
const CHAR_WIDTH_SHARE = 0.58;

/** The arrow heads. A filled head is a call that waits; an open head is a message or a return. */
const HEAD_FILLED = "pplot-sequence-head";
const HEAD_OPEN = "pplot-sequence-head-open";

/** What the picture shows for one participant. */
export interface ParticipantView {
  label: string;
  /** A quieter second line: where the participant lives. May be empty. */
  place: string;
  /** Colour of the kind mark. */
  color: string;
}

/** What the picture shows for one row: a call or a return. */
export interface RowView {
  /** The caption on the arrow, without the step number. May be empty. */
  caption: string;
  /** A sentence for screen readers and for the tooltip. */
  description: string;
}

/** Everything needed to draw a sequence. */
export interface SequenceViewInput {
  sequence: Sequence;
  /** One entry per participant, per row and per group, in the order of the sequence. */
  participants: readonly ParticipantView[];
  rows: readonly RowView[];
  groups: readonly string[];
  /** Frames around parts of the scenario: loops, options, branches. */
  blocks?: readonly SequenceBlock[];
  settings: SequenceConfig;
  /**
   * Called with the position of a participant, a row or a group when the reader activates
   * it. Without them (a picture for a file) nothing is a button.
   */
  onParticipant?(position: number): void;
  onRow?(position: number): void;
  onGroup?(position: number): void;
}

/** Makes an element with attributes. */
type Make<T> = (name: string, attributes?: Record<string, string | number>) => T;

/** Cuts a text to a width in pixels, by an estimate of the character width. */
function fit(text: string, widthPx: number, fontPx = FONT_PX): string {
  return truncateToWidth(text, widthPx, (part) => [...part].length * fontPx * CHAR_WIDTH_SHARE);
}

/** Makes an element act as a button for the mouse and the keyboard, when there is an action. */
function activate<T>(element: SvgNode<T>, label: string, action: (() => void) | undefined): void {
  if (!action) return;
  element.setAttribute("tabindex", "0");
  element.setAttribute("role", "button");
  element.setAttribute("aria-label", label);
  element.addEventListener("click", action);
  element.addEventListener("keydown", (event) => {
    const key = (event as KeyboardEvent).key;
    if (key !== "Enter" && key !== " ") return;
    event.preventDefault();
    action();
  });
}

/** An arrow-head marker. An open head is two lines; a filled head is a triangle. */
function headMarker<T extends SvgNode<T>>(svg: Make<T>, id: string, open: boolean): T {
  const marker = svg("marker", {
    id,
    viewBox: "0 0 10 10",
    refX: 9,
    refY: 5,
    markerWidth: 9,
    markerHeight: 9,
    orient: "auto-start-reverse",
  });
  marker.append(
    open
      ? svg("path", { d: "M 0 1 L 10 5 L 0 9", class: "head-open" })
      : svg("path", { d: "M 0 1 L 10 5 L 0 9 z", class: "head" }),
  );
  return marker;
}

/**
 * The middle of each row from the top, as a function of the row's position. Rows have the
 * same height, plus room for blocks: above the first row of a block for its name (one band
 * per block that starts there), above a branch for its divider, and below the last row of
 * a block. Position `rowCount` is the place after the last row.
 */
function rowPositions(
  rowCount: number,
  blocks: readonly SequenceBlock[],
  firstRow: number,
  rowHeight: number,
): (row: number) => number {
  const extra = new Array<number>(rowCount + 1).fill(0);
  for (const block of blocks) {
    extra[block.firstRow]! += BLOCK_TOP_PX;
    for (const branch of block.branches) {
      if (branch.row !== block.firstRow) extra[branch.row]! += BRANCH_TOP_PX;
    }
    extra[block.lastRow + 1]! += BLOCK_BOTTOM_PX;
  }
  const middles: number[] = [];
  let added = 0;
  for (let row = 0; row <= rowCount; row++) {
    added += extra[row]!;
    middles.push(firstRow + row * rowHeight + added);
  }
  return (row) => middles[row]!;
}

/** The kind of a block as it is written on its frame. */
const BLOCK_NAMES: Readonly<Record<SequenceBlock["kind"], string>> = {
  parallel: "parallel",
  optional: "optional",
  loop: "loop",
  alternative: "alternative",
};

/**
 * The frame of a block: a box around its rows and columns, its kind and label in the top
 * left corner, and a dashed line with a label where each further branch begins.
 *
 * Blocks that start or end on the same row are stacked: the outer one gets the outer band.
 */
function blockFrame<T extends SvgNode<T>>(
  svg: Make<T>,
  block: SequenceBlock,
  blocks: readonly SequenceBlock[],
  place: {
    centre(column: number): number;
    rowY(row: number): number;
    columnWidth: number;
    rowHeight: number;
  },
): T {
  const { centre, rowY, columnWidth, rowHeight } = place;
  // Blocks that start on the same row and lie inside this one take the bands below its band.
  const innerStarting = blocks.filter(
    (other) => other.firstRow === block.firstRow && other.depth > block.depth,
  ).length;
  const innerEnding = blocks.filter(
    (other) => other.lastRow === block.lastRow && other.depth > block.depth,
  ).length;
  const inset = BLOCK_INSET_PX + block.depth * BLOCK_NEST_PX;
  const left = centre(block.firstColumn) - columnWidth / 2 + inset;
  const right = centre(block.lastColumn) + columnWidth / 2 - inset;
  const top = rowY(block.firstRow) - rowHeight / 2 - BLOCK_TOP_PX * (innerStarting + 1);
  const bottom = rowY(block.lastRow) + rowHeight / 2 + BLOCK_BOTTOM_PX * innerEnding + 2;
  const group = svg("g", { class: `block ${block.kind}` });
  group.append(svg("rect", { x: left, y: top, width: right - left, height: bottom - top, rx: 4 }));
  // The name tab: the kind in bold, the label in brackets after it.
  const name = BLOCK_NAMES[block.kind];
  const nameWidth = [...name].length * FONT_PX * CHAR_WIDTH_SHARE + 14;
  const tabBottom = top + BLOCK_TOP_PX - 6;
  group.append(
    svg("path", {
      d: `M ${left} ${tabBottom} H ${left + nameWidth - 6} L ${left + nameWidth} ${tabBottom - 6} V ${top}`,
      class: "tab",
    }),
  );
  const kind = svg("text", { x: left + 7, y: top + (BLOCK_TOP_PX - 6) / 2, class: "block-kind" });
  kind.textContent = name;
  group.append(kind);
  // Beside the name: the label of the block and the label of its first branch.
  const first = block.branches.find((branch) => branch.row === block.firstRow);
  const header = [block.label, first?.label ?? ""].filter((text) => text !== "");
  if (header.length > 0) {
    const label = svg("text", {
      x: left + nameWidth + 8,
      y: top + (BLOCK_TOP_PX - 6) / 2,
      class: "block-label",
    });
    label.textContent = fit(
      header.map((text) => `[${text}]`).join(" "),
      right - left - nameWidth - 16,
    );
    group.append(label);
  }
  for (const branch of block.branches) {
    if (branch.row === block.firstRow) continue;
    // The line lies in the room made above the branch's first row.
    const y = rowY(branch.row) - rowHeight / 2 - BRANCH_TOP_PX + 4;
    group.append(svg("line", { x1: left, y1: y, x2: right, y2: y, class: "divider" }));
    if (branch.label !== "") {
      const label = svg("text", { x: left + 7, y: y + BRANCH_TOP_PX / 2, class: "block-label" });
      label.textContent = fit(`[${branch.label}]`, right - left - 14);
      group.append(label);
    }
  }
  return group;
}

/**
 * Builds the picture. The caller puts it into a scrolling box: a long scenario is taller
 * than the view, and a scenario with many participants is wider.
 */
export function buildSequenceView<T extends SvgNode<T>>(
  input: SequenceViewInput,
  create: (name: string) => T,
): T {
  const svg = (name: string, attributes: Record<string, string | number> = {}): T => {
    const element = create(name);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
    return element;
  };
  const { sequence, settings } = input;
  const columnWidth = settings.columnWidth;
  const rowHeight = settings.rowHeight;
  const columns = sequence.participants.length;
  const headWidth = columnWidth * (1 - HEAD_GAP_SHARE);
  const centre = (column: number) => MARGIN_PX + columnWidth * (column + 0.5);
  // Group boxes need a line for their label above the participants.
  const headTop = MARGIN_PX + (sequence.groups.length > 0 ? GROUP_LABEL_PX : 0);
  const firstRow = headTop + HEAD_HEIGHT_PX + FIRST_ROW_GAP_PX + rowHeight / 2;
  const blocks = input.blocks ?? [];
  const rowY = rowPositions(sequence.rows.length, blocks, firstRow, rowHeight);
  const width = MARGIN_PX * 2 + columnWidth * Math.max(1, columns);
  const height = rowY(sequence.rows.length) + MARGIN_PX - rowHeight / 2;

  const root = svg("svg", {
    width,
    height,
    viewBox: `0 0 ${width} ${height}`,
    role: "group",
    "aria-label": "Sequence of the scenario",
  });
  const defs = svg("defs");
  defs.append(headMarker(svg, HEAD_FILLED, false), headMarker(svg, HEAD_OPEN, true));
  root.append(defs);

  // Group boxes lie under everything else.
  sequence.groups.forEach((group, position) => {
    const left = centre(group.first) - columnWidth / 2 + GROUP_INSET_PX;
    const right = centre(group.last) + columnWidth / 2 - GROUP_INSET_PX;
    const element = svg("g", { class: "group" });
    element.append(
      svg("rect", {
        x: left,
        y: MARGIN_PX - 6,
        width: right - left,
        height: height - MARGIN_PX,
        rx: 10,
      }),
    );
    const label = svg("text", { x: left + 10, y: MARGIN_PX + 6, class: "group-label" });
    label.textContent = fit(input.groups[position]!, right - left - 20, FONT_PX - 1);
    const title = svg("title");
    title.textContent = input.groups[position]!;
    element.append(label, title);
    const onGroup = input.onGroup;
    activate(
      label,
      `Group ${input.groups[position]!}. Show it on the map.`,
      onGroup && (() => onGroup(position)),
    );
    root.append(element);
  });

  // Lifelines next, so that arrows and boxes lie over them.
  for (let column = 0; column < columns; column++) {
    root.append(
      svg("line", {
        x1: centre(column),
        y1: headTop + HEAD_HEIGHT_PX,
        x2: centre(column),
        y2: height - MARGIN_PX / 2,
        class: "lifeline",
      }),
    );
  }

  for (const block of blocks) {
    root.append(blockFrame(svg, block, blocks, { centre, rowY, columnWidth, rowHeight }));
  }

  // Activation bars, on the lifelines and under the arrows. Outer bars come first, so a bar
  // inside another is drawn over it.
  const barLeft = (column: number, depth: number) =>
    centre(column) - BAR_WIDTH_PX / 2 + depth * BAR_SHIFT_PX;
  for (const bar of sequence.activations) {
    root.append(
      svg("rect", {
        x: barLeft(bar.column, bar.depth),
        y: rowY(bar.firstRow) - BAR_OVERHANG_PX,
        width: BAR_WIDTH_PX,
        height: rowY(bar.lastRow) - rowY(bar.firstRow) + 2 * BAR_OVERHANG_PX,
        class: "activation",
      }),
    );
  }
  /**
   * Where an arrow meets a column in a row: on the side of the innermost bar that covers the
   * row, or on the lifeline when no bar does.
   */
  const meet = (column: number, row: number, side: "left" | "right"): number => {
    let depth = -1;
    for (const bar of sequence.activations) {
      if (bar.column === column && bar.firstRow <= row && bar.lastRow >= row) {
        depth = Math.max(depth, bar.depth);
      }
    }
    if (depth < 0) return centre(column);
    return barLeft(column, depth) + (side === "right" ? BAR_WIDTH_PX : 0);
  };

  input.participants.forEach((participant, column) => {
    const group = svg("g", { class: "participant" });
    const left = centre(column) - headWidth / 2;
    group.append(
      svg("rect", { x: left, y: headTop, width: headWidth, height: HEAD_HEIGHT_PX, rx: 8 }),
    );
    const dot = svg("circle", { cx: left + 14, cy: headTop + 16, r: 4, fill: participant.color });
    const name = svg("text", { x: left + 24, y: headTop + 16, class: "name" });
    name.textContent = fit(participant.label, headWidth - 32);
    group.append(dot, name);
    if (participant.place !== "") {
      const place = svg("text", { x: left + 10, y: headTop + 33, class: "place" });
      place.textContent = fit(participant.place, headWidth - 20, FONT_PX - 1);
      group.append(place);
    }
    const title = svg("title");
    title.textContent =
      participant.place === "" ? participant.label : `${participant.label} (${participant.place})`;
    group.append(title);
    const onParticipant = input.onParticipant;
    activate(
      group,
      `Participant ${participant.label}. Show it on the map.`,
      onParticipant && (() => onParticipant(column)),
    );
    root.append(group);
  });

  sequence.rows.forEach((row, position) => {
    const step = sequence.steps[row.step]!;
    const view = input.rows[position]!;
    const y = rowY(position);
    const group = svg("g", { class: row.isReturn ? "step return" : "step" });
    const numbered = view.caption === "" ? `${step.number}` : `${step.number}. ${view.caption}`;
    const text = row.isReturn ? view.caption : numbered;
    const label = svg("text", { class: "caption" });
    // A return runs the other way: from the callee back to the caller.
    const start = row.isReturn ? step.to : step.from;
    const end = row.isReturn ? step.from : step.to;
    const head = row.isReturn || step.async ? HEAD_OPEN : HEAD_FILLED;
    if (start === end) {
      // A call inside one participant: a small loop at the right of its lifeline or bar.
      const x = meet(start, position, "right");
      group.append(
        svg("path", {
          d: `M ${x} ${y - 8} H ${x + SELF_LOOP_PX} V ${y + 8} H ${x + 2}`,
          class: "arrow",
          "marker-end": `url(#${head})`,
        }),
      );
      label.setAttribute("x", String(x + SELF_LOOP_PX + 8));
      label.setAttribute("y", String(y));
      label.textContent = fit(text, columnWidth - SELF_LOOP_PX - 16);
    } else {
      // The arrow leaves its start on the side that faces its end, and meets the end on the
      // side that faces the start.
      const goesRight = end > start;
      const from = meet(start, position, goesRight ? "right" : "left");
      const to = meet(end, position, goesRight ? "left" : "right");
      group.append(
        svg("line", {
          x1: from,
          y1: y,
          // The head ends just before the lifeline, so its point stays sharp.
          x2: to + (to > from ? -1 : 1),
          y2: y,
          class: "arrow",
          "marker-end": `url(#${head})`,
        }),
      );
      label.setAttribute("x", String((from + to) / 2));
      label.setAttribute("y", String(y - 8));
      label.setAttribute("text-anchor", "middle");
      label.textContent = fit(text, Math.abs(to - from) - 16);
    }
    const title = svg("title");
    title.textContent = view.description;
    group.append(label, title);
    const spoken = row.isReturn ? "Return of step" : "Step";
    const onRow = input.onRow;
    activate(
      group,
      `${spoken} ${step.number}: ${view.description} Show it on the map.`,
      onRow && (() => onRow(position)),
    );
    root.append(group);
  });
  return root;
}

/** What the picture shows for a sequence: the texts and colours of its parts. */
export interface SequenceTexts {
  participants: ParticipantView[];
  rows: RowView[];
  groups: string[];
}

/**
 * The texts of a sequence: each participant's name, place and colour, each row's caption
 * and sentence, each group's name. The viewer and the exported picture use the same texts.
 */
export function describeSequence(
  index: MapIndex,
  kinds: Map<string, ResolvedKind>,
  links: readonly MapLink[],
  sequence: Sequence,
  theme: Theme,
): SequenceTexts {
  const nameOf = (column: number) => labelOf(index.nodes[sequence.participants[column]!]!);
  return {
    participants: sequence.participants.map((ix) => {
      const node = index.nodes[ix]!;
      const parent = index.parent[ix]!;
      return {
        label: labelOf(node),
        place: parent === ROOT ? "" : labelOf(index.nodes[parent]!),
        color: theme.tones[kindOf(kinds, node, index.children[ix]!.length > 0).tone],
      };
    }),
    rows: sequence.rows.map((row) => {
      const step = sequence.steps[row.step]!;
      const link = links[step.link]!;
      const from = nameOf(step.from);
      const to = nameOf(step.to);
      if (row.isReturn) {
        const back = step.returns ?? "";
        return {
          caption: back,
          description: `${to} returns${back === "" ? "" : ` ${back}`} to ${from}.`,
        };
      }
      const caption = linkCaption(link) || (link.kind ?? "");
      const what = caption === "" ? "" : `: ${caption}`;
      const waits = step.async ? " The caller does not wait." : "";
      const note = link.description ? ` ${link.description}` : "";
      return { caption, description: `${from} → ${to}${what}.${waits}${note}` };
    }),
    groups: sequence.groups.map((group) => labelOf(index.nodes[group.node]!)),
  };
}

/** The values that the style rules of the picture need. */
export interface SequenceStyleValues {
  surface: string;
  border: string;
  accent: string;
  font: string;
  /** Font sizes of normal and of small text, with their unit. */
  small: string;
  tiny: string;
}

/**
 * The style rules of the picture's parts, under a scope selector. The viewer fills the
 * values with its CSS variables, so the picture follows the theme; an exported file gets
 * the colours themselves. Rules for behaviour (pointer, focus) belong to the viewer only.
 * Text takes `currentColor`, so the scope sets the text colour.
 */
export function sequenceCss(scope: string, value: SequenceStyleValues): string {
  return `${scope} { font: ${value.small} ${value.font}; }
${scope} text { dominant-baseline: middle; fill: currentColor; }
${scope} .place { opacity: 0.65; font-size: ${value.tiny}; }
${scope} .name { font-weight: 600; }
${scope} .lifeline { stroke: currentColor; stroke-opacity: 0.3; stroke-dasharray: 4 4; }
${scope} .participant rect { fill: ${value.surface}; stroke: ${value.border}; }
${scope} .block rect, ${scope} .block .tab { fill: none; stroke: currentColor; stroke-opacity: 0.5; }
${scope} .block .divider { stroke: currentColor; stroke-opacity: 0.5; stroke-dasharray: 5 4; }
${scope} .block-kind { font-size: ${value.tiny}; font-weight: 600; }
${scope} .block-label { font-size: ${value.tiny}; font-style: italic; opacity: 0.8; }
${scope} .activation { fill: ${value.surface}; stroke: currentColor; stroke-opacity: 0.45; }
${scope} .arrow { stroke: ${value.accent}; stroke-width: 1.5; fill: none; }
${scope} .head { fill: ${value.accent}; }
${scope} .head-open { fill: none; stroke: ${value.accent}; stroke-width: 1.5; }
${scope} .return .arrow { stroke-dasharray: 5 4; }
${scope} .return .caption { font-style: italic; opacity: 0.8; }
${scope} .group rect { fill: ${value.accent}; fill-opacity: 0.05; stroke: currentColor; stroke-opacity: 0.25; }
${scope} .group-label { font-size: ${value.tiny}; font-weight: 600; opacity: 0.75; }`;
}
