/**
 * Draws a sequence (see `core/sequence.ts`) as an SVG picture: one column per participant,
 * time from the top to the bottom, one arrow per step.
 *
 * Every text from the map is set with `textContent`. Nothing is ever parsed as markup.
 */
import type { SequenceConfig } from "../core/config";
import { truncateToWidth } from "../core/text";
import type { Sequence } from "../core/sequence";

const SVG_NS = "http://www.w3.org/2000/svg";
/** Space around the picture, and the height of a participant's box. */
const MARGIN_PX = 24;
const HEAD_HEIGHT_PX = 44;
/** Space between the participant boxes and the first step. */
const FIRST_ROW_GAP_PX = 18;
/** Gap between two participant boxes, as a share of the column width. */
const HEAD_GAP_SHARE = 0.12;
/** Width of the loop of a call inside one participant. */
const SELF_LOOP_PX = 34;
const FONT_PX = 12;
/** Estimated width of one character, as a share of the font size. Used only to cut long text. */
const CHAR_WIDTH_SHARE = 0.58;

/** What the picture shows for one participant. */
export interface ParticipantView {
  label: string;
  /** A quieter second line: where the participant lives. May be empty. */
  place: string;
  /** Colour of the kind mark. */
  color: string;
}

/** What the picture shows for one step. */
export interface StepView {
  /** The caption on the arrow, without the number. May be empty. */
  caption: string;
  /** A sentence for screen readers and for the tooltip. */
  description: string;
}

/** Everything needed to draw a sequence. */
export interface SequenceViewInput {
  sequence: Sequence;
  /** One entry per participant and per step, in the order of the sequence. */
  participants: readonly ParticipantView[];
  steps: readonly StepView[];
  settings: SequenceConfig;
  /** Called with the position of a participant or a step when the reader activates it. */
  onParticipant(position: number): void;
  onStep(position: number): void;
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
  const firstRow = MARGIN_PX + HEAD_HEIGHT_PX + FIRST_ROW_GAP_PX + rowHeight / 2;
  const rowY = (row: number) => firstRow + row * rowHeight;
  const width = MARGIN_PX * 2 + columnWidth * Math.max(1, columns);
  const height = rowY(sequence.steps.length) + MARGIN_PX - rowHeight / 2;

  const root = svg("svg", {
    width,
    height,
    viewBox: `0 0 ${width} ${height}`,
    role: "group",
    "aria-label": "Sequence of the scenario",
  });
  // The arrow head. `context-stroke` is not supported everywhere, so the head has its own class.
  const defs = svg("defs");
  const marker = svg("marker", {
    id: "panora-sequence-head",
    viewBox: "0 0 10 10",
    refX: 9,
    refY: 5,
    markerWidth: 9,
    markerHeight: 9,
    orient: "auto-start-reverse",
  });
  marker.append(svg("path", { d: "M 0 1 L 10 5 L 0 9 z", class: "head" }));
  defs.append(marker);
  root.append(defs);

  // Lifelines first, so that arrows and boxes lie over them.
  for (let column = 0; column < columns; column++) {
    root.append(
      svg("line", {
        x1: centre(column),
        y1: MARGIN_PX + HEAD_HEIGHT_PX,
        x2: centre(column),
        y2: height - MARGIN_PX / 2,
        class: "lifeline",
      }),
    );
  }

  input.participants.forEach((participant, column) => {
    const group = svg("g", { class: "participant" });
    const left = centre(column) - headWidth / 2;
    group.append(
      svg("rect", { x: left, y: MARGIN_PX, width: headWidth, height: HEAD_HEIGHT_PX, rx: 8 }),
    );
    const dot = svg("circle", { cx: left + 14, cy: MARGIN_PX + 16, r: 4 });
    dot.style.fill = participant.color;
    const name = svg("text", { x: left + 24, y: MARGIN_PX + 16, class: "name" });
    name.textContent = fit(participant.label, headWidth - 32);
    group.append(dot, name);
    if (participant.place !== "") {
      const place = svg("text", { x: left + 10, y: MARGIN_PX + 33, class: "place" });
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

  sequence.steps.forEach((step, row) => {
    const view = input.steps[row]!;
    const y = rowY(row);
    const group = svg("g", { class: "step" });
    const text = view.caption === "" ? `${step.number}` : `${step.number}. ${view.caption}`;
    const label = svg("text", { class: "caption" });
    if (step.from === step.to) {
      // A call inside one participant: a small loop at the right of its lifeline.
      const x = centre(step.from);
      group.append(
        svg("path", {
          d: `M ${x} ${y - 8} H ${x + SELF_LOOP_PX} V ${y + 8} H ${x + 2}`,
          class: "arrow",
          "marker-end": "url(#panora-sequence-head)",
        }),
      );
      label.setAttribute("x", String(x + SELF_LOOP_PX + 8));
      label.setAttribute("y", String(y));
      label.textContent = fit(text, columnWidth - SELF_LOOP_PX - 16);
    } else {
      const from = centre(step.from);
      const to = centre(step.to);
      group.append(
        svg("line", {
          x1: from,
          y1: y,
          // The head ends just before the lifeline, so its point stays sharp.
          x2: to + (to > from ? -1 : 1),
          y2: y,
          class: "arrow",
          "marker-end": "url(#panora-sequence-head)",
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
    activate(group, `Step ${step.number}: ${view.description} Show it on the map.`, () =>
      input.onStep(row),
    );
    root.append(group);
  });
  return root;
}
