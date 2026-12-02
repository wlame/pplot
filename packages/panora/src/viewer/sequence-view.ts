/**
 * Draws a sequence (see `core/sequence.ts`) as an SVG picture: one column per participant,
 * time from the top to the bottom, one arrow per call or return.
 *
 * Every text from the map is set with `textContent`. Nothing is ever parsed as markup.
 */
import type { SequenceConfig } from "../core/config";
import type { Sequence } from "../core/sequence";
import { truncateToWidth } from "../core/text";

const SVG_NS = "http://www.w3.org/2000/svg";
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
const FONT_PX = 12;
/** Estimated width of one character, as a share of the font size. Used only to cut long text. */
const CHAR_WIDTH_SHARE = 0.58;

/** The arrow heads. A filled head is a call that waits; an open head is a message or a return. */
const HEAD_FILLED = "panora-sequence-head";
const HEAD_OPEN = "panora-sequence-head-open";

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
  settings: SequenceConfig;
  /** Called with the position of a participant, a row or a group when the reader activates it. */
  onParticipant(position: number): void;
  onRow(position: number): void;
  onGroup(position: number): void;
}

function svg<K extends keyof SVGElementTagNameMap>(
  name: K,
  attributes: Record<string, string | number> = {},
): SVGElementTagNameMap[K] {
  const element = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
  return element;
}

/** Cuts a text to a width in pixels, by an estimate of the character width. */
function fit(text: string, widthPx: number, fontPx = FONT_PX): string {
  return truncateToWidth(text, widthPx, (part) => [...part].length * fontPx * CHAR_WIDTH_SHARE);
}

/** Makes an element act as a button for the mouse and the keyboard. */
function activate(element: SVGElement, label: string, action: () => void): void {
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
function headMarker(id: string, open: boolean): SVGMarkerElement {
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
 * Builds the picture. The caller puts it into a scrolling box: a long scenario is taller
 * than the view, and a scenario with many participants is wider.
 */
export function buildSequenceView(input: SequenceViewInput): SVGSVGElement {
  const { sequence, settings } = input;
  const columnWidth = settings.columnWidth;
  const rowHeight = settings.rowHeight;
  const columns = sequence.participants.length;
  const headWidth = columnWidth * (1 - HEAD_GAP_SHARE);
  const centre = (column: number) => MARGIN_PX + columnWidth * (column + 0.5);
  // Group boxes need a line for their label above the participants.
  const headTop = MARGIN_PX + (sequence.groups.length > 0 ? GROUP_LABEL_PX : 0);
  const firstRow = headTop + HEAD_HEIGHT_PX + FIRST_ROW_GAP_PX + rowHeight / 2;
  const rowY = (row: number) => firstRow + row * rowHeight;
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
  defs.append(headMarker(HEAD_FILLED, false), headMarker(HEAD_OPEN, true));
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
    activate(label, `Group ${input.groups[position]!}. Show it on the map.`, () =>
      input.onGroup(position),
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
    const dot = svg("circle", { cx: left + 14, cy: headTop + 16, r: 4 });
    dot.style.fill = participant.color;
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
    activate(group, `Participant ${participant.label}. Show it on the map.`, () =>
      input.onParticipant(column),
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
    activate(group, `${spoken} ${step.number}: ${view.description} Show it on the map.`, () =>
      input.onRow(position),
    );
    root.append(group);
  });
  return root;
}
