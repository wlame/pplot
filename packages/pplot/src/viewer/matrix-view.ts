/**
 * The dependency matrix as a picture: the children of a container as rows and columns, a
 * square per pair, and in it the number of links from the row's child to the column's.
 *
 * The picture is built through `SvgNode`, like the sequence and the paths: in the viewer
 * the nodes are DOM elements, for a file they are `SvgText` nodes. A square with links is
 * filled, stronger with more links. A square between two items that lead to each other
 * has a frame: it is part of a cycle. The diagonal shows the links inside an item. When
 * links cross the border of the container, one more column and one more row count them.
 *
 * In the viewer, pointing at a square marks the names of its row and its column. A press
 * on a filled square or on a name asks the owner to show that arrow or that item on the
 * map. Every text from the map is set with `textContent`.
 */
import { linkCaption } from "../core/conditions";
import type { LinkTable } from "../core/links";
import type { MatrixModel } from "../core/matrix";
import { truncateToWidth } from "../core/text";
import { labelOf, type MapIndex } from "../core/tree";
import type { MapLink } from "../core/types";
import type { SvgNode } from "./svg-text";

/** Space around the picture. */
const MARGIN_PX = 24;
/** The side of one square, and the room between two squares. */
const CELL_PX = 28;
const CELL_GAP_PX = 2;
const CELL_RADIUS_PX = 3;
const FONT_PX = 13;
/** Estimated width of one character, as a share of the font size. */
const CHAR_WIDTH_SHARE = 0.6;
/** The shortest and the longest a name can be drawn. */
const MIN_NAME_PX = 60;
const MAX_NAME_PX = 220;
/** Room between the names and the squares. */
const NAME_GAP_PX = 8;
/** Room between the squares of the items and the row and column of the outside. */
const OUTSIDE_GAP_PX = 8;
/** The names of the columns stand at this angle; its sine and cosine are the same. */
const HEADING_ANGLE = -45;
const HEADING_SHARE = Math.SQRT1_2;
/** The weakest and the strongest fill of a square with links. */
const MIN_FILL = 0.2;
const MAX_FILL = 0.65;
/** The name of the row and the column for the links that cross the border. */
const OUTSIDE = "outside";

/** What the picture shows, besides the model. */
export interface MatrixTexts {
  /** The name of every item, in the order of the rows. */
  labels: string[];
  /** A sentence for every square with links, by the position of the square. */
  cellTitles: Map<number, string>;
}

/** Everything needed to draw the matrix. */
export interface MatrixViewInput extends MatrixTexts {
  model: MatrixModel;
  /** The name of the container. */
  title: string;
  /** Called when the reader asks to see an item on the map. */
  onChooseItem?(item: number): void;
  /** Called when the reader asks to see the arrow of a square on the map. */
  onChooseCell?(row: number, column: number): void;
}

/** "1 link", "3 links". */
const linkCount = (count: number) => `${count} link${count === 1 ? "" : "s"}`;

/** The texts of a matrix, from the map. */
export function describeMatrix(
  index: MapIndex,
  links: LinkTable,
  source: readonly MapLink[],
  model: MatrixModel,
): MatrixTexts {
  const size = model.items.length;
  const labels = model.items.map((node) => labelOf(index.nodes[node]!));
  const cellTitles = new Map<number, string>();
  for (const [cell, members] of model.links) {
    const row = Math.floor(cell / size);
    const column = cell % size;
    // The captions of the links behind the square, each once.
    const captions = new Set<string>();
    for (const link of members) {
      const written = source[links.original[link]!];
      const caption = written ? linkCaption(written) : "";
      if (caption !== "") captions.add(caption);
    }
    const what = captions.size > 0 ? ` (${[...captions].join(", ")})` : "";
    const ends =
      row === column ? `Inside ${labels[row]!}` : `${labels[row]!} to ${labels[column]!}`;
    const cycle = model.cyclic[cell] === 1 ? ". Part of a cycle" : "";
    cellTitles.set(cell, `${ends}: ${linkCount(members.length)}${what}${cycle}`);
  }
  return { labels, cellTitles };
}

/** What the matrix holds, in one sentence: for the line under the picture. */
export function matrixSummary(model: MatrixModel): string {
  const size = `${model.items.length} items, ${linkCount(model.between)} between them.`;
  if (model.cycles === 0) return `${size} No cycles.`;
  const groups =
    model.cycles === 1 ? "1 group of items leads" : `${model.cycles} groups of items lead`;
  return `${size} ${groups} to each other: the framed squares.`;
}

/** Cuts a text to a width in pixels, by an estimate of the character width. */
function fit(text: string, widthPx: number): string {
  return truncateToWidth(text, widthPx, (part) => [...part].length * FONT_PX * CHAR_WIDTH_SHARE);
}

/**
 * Builds the picture.
 *
 * @param create Makes one element: a DOM element, or an `SvgText` for a file.
 */
export function buildMatrixView<T extends SvgNode<T>>(
  input: MatrixViewInput,
  create: (name: string) => T,
): T {
  const svg = (name: string, attributes: Record<string, string | number> = {}): T => {
    const element = create(name);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
    return element;
  };
  const { model, labels } = input;
  const size = model.items.length;
  const interactive = input.onChooseItem !== undefined || input.onChooseCell !== undefined;
  const hasOutside =
    model.toOutside.some((count) => count > 0) || model.fromOutside.some((count) => count > 0);

  // The room of the names: the longest one, within limits. The column names lean, so
  // they need that room upwards and, past the last column, to the right.
  const longest = Math.max(OUTSIDE.length, ...labels.map((label) => [...label].length));
  const nameWidth = Math.min(
    MAX_NAME_PX,
    Math.max(MIN_NAME_PX, longest * FONT_PX * CHAR_WIDTH_SHARE),
  );
  const leaning = nameWidth * HEADING_SHARE;
  const left = MARGIN_PX + nameWidth + NAME_GAP_PX;
  const top = MARGIN_PX + leaning + NAME_GAP_PX;
  const outsideAt = size * CELL_PX + OUTSIDE_GAP_PX;
  const gridSide = hasOutside ? outsideAt + CELL_PX : size * CELL_PX;
  const width = left + gridSide + leaning + MARGIN_PX;
  const height = top + gridSide + MARGIN_PX;
  /** Where a row or a column starts. The position `size` is the one of the outside. */
  const startOf = (position: number) => (position === size ? outsideAt : position * CELL_PX);

  const root = svg("svg", {
    width,
    height,
    viewBox: `0 0 ${width} ${height}`,
    role: "group",
    "aria-label": `Links between the items of ${input.title}`,
  });

  /** Runs the action on a press, and on Enter or Space when the element has the focus. */
  const button = (element: T, label: string, action: () => void) => {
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
  };

  // The names: one per row at the left, one per column above, leaning.
  const rowNames: T[] = [];
  const columnNames: T[] = [];
  const nameOf = (position: number) => (position === size ? OUTSIDE : labels[position]!);
  const positions = hasOutside ? size + 1 : size;
  for (let position = 0; position < positions; position++) {
    const middle = startOf(position) + CELL_PX / 2;
    const kind = position === size ? "name outside" : "name";
    const text = fit(nameOf(position), nameWidth);
    const row = svg("text", {
      class: `${kind} row`,
      x: left - NAME_GAP_PX,
      y: top + middle,
      "text-anchor": "end",
    });
    row.textContent = text;
    const column = svg("text", {
      class: `${kind} column`,
      transform: `translate(${left + middle},${top - NAME_GAP_PX}) rotate(${HEADING_ANGLE})`,
    });
    column.textContent = text;
    if (interactive && position < size) {
      const show = () => input.onChooseItem?.(position);
      button(row, `${labels[position]!}. Show on the map`, show);
      button(column, `${labels[position]!}. Show on the map`, show);
    }
    rowNames.push(row);
    columnNames.push(column);
    root.append(row, column);
  }

  /** Marks the names of the row and the column that the reader points at. */
  const point = (row: number | null, column: number | null) => {
    rowNames.forEach((name, position) => {
      const kind = position === size ? "name outside" : "name";
      name.setAttribute("class", `${kind} row${position === row ? " on" : ""}`);
    });
    columnNames.forEach((name, position) => {
      const kind = position === size ? "name outside" : "name";
      name.setAttribute("class", `${kind} column${position === column ? " on" : ""}`);
    });
  };

  // The strongest fill is for the pair with the most links.
  let most = 1;
  model.counts.forEach((count, cell) => {
    if (Math.floor(cell / size) !== cell % size) most = Math.max(most, count);
  });

  /** Draws one square. */
  const addCell = (row: number, column: number, count: number, kind: string, title: string) => {
    const group = svg("g", { class: `cell ${kind}${count > 0 ? " filled" : ""}` });
    const box = svg("rect", {
      class: "box",
      x: left + startOf(column) + CELL_GAP_PX / 2,
      y: top + startOf(row) + CELL_GAP_PX / 2,
      width: CELL_PX - CELL_GAP_PX,
      height: CELL_PX - CELL_GAP_PX,
      rx: CELL_RADIUS_PX,
    });
    if (count > 0 && kind.startsWith("pair")) {
      const strength = MIN_FILL + ((MAX_FILL - MIN_FILL) * count) / most;
      box.setAttribute("style", `fill-opacity: ${strength.toFixed(2)}`);
    }
    group.append(box);
    if (count > 0) {
      const number = svg("text", {
        class: "count",
        x: left + startOf(column) + CELL_PX / 2,
        y: top + startOf(row) + CELL_PX / 2,
        "text-anchor": "middle",
      });
      number.textContent = String(count);
      const tip = svg("title");
      tip.textContent = title;
      group.append(number, tip);
    }
    if (interactive) {
      group.addEventListener("pointerenter", () => point(row, column));
      group.addEventListener("pointerleave", () => point(null, null));
      group.addEventListener("focus", () => point(row, column));
      group.addEventListener("blur", () => point(null, null));
    }
    root.append(group);
    return group;
  };

  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      const cell = row * size + column;
      const count = model.counts[cell]!;
      const title = input.cellTitles.get(cell) ?? "";
      if (row === column) {
        const group = addCell(row, column, count, "inside", title);
        if (interactive && count > 0) button(group, title, () => input.onChooseItem?.(row));
        continue;
      }
      const kind = model.cyclic[cell] === 1 ? "pair cyclic" : "pair";
      const group = addCell(row, column, count, kind, title);
      if (interactive && count > 0) button(group, title, () => input.onChooseCell?.(row, column));
    }
    if (!hasOutside) continue;
    const leaving = model.toOutside[row]!;
    const entering = model.fromOutside[row]!;
    addCell(
      row,
      size,
      leaving,
      "outside",
      `${labels[row]!} to outside ${input.title}: ${linkCount(leaving)}`,
    );
    addCell(
      size,
      row,
      entering,
      "outside",
      `From outside ${input.title} to ${labels[row]!}: ${linkCount(entering)}`,
    );
  }
  return root;
}

/** The colours and fonts that the picture needs: CSS variables in the viewer, values in a file. */
export interface MatrixStyleValues {
  accent: string;
  /** The colour of the frame of a square that is part of a cycle. */
  warn: string;
  font: string;
  /** The font size, with its unit. */
  small: string;
}

/**
 * The style rules of the picture.
 *
 * @param scope The selector of the SVG element, so the rules touch nothing else.
 */
export function matrixCss(scope: string, value: MatrixStyleValues): string {
  return `${scope} { font: ${value.small} ${value.font}; }
${scope} text { dominant-baseline: middle; fill: currentColor; }
${scope} .name { fill-opacity: 0.72; }
${scope} .name.outside { font-style: italic; fill-opacity: 0.5; }
${scope} .name.on { fill: ${value.accent}; fill-opacity: 1; font-weight: 600; }
${scope} .box { fill: currentColor; fill-opacity: 0.05; }
${scope} .pair.filled .box { fill: ${value.accent}; }
${scope} .inside .box { fill-opacity: 0.14; }
${scope} .outside.filled .box { fill-opacity: 0.1; }
${scope} .cyclic.filled .box { stroke: ${value.warn}; stroke-width: 2; }
${scope} .count { font-weight: 600; pointer-events: none; }
${scope} .inside .count, ${scope} .outside .count { font-weight: 400; fill-opacity: 0.6; }`;
}
