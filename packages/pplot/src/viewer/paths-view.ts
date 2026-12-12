/**
 * Draws the paths through the lanes of a container (see `core/paths.ts`) as an SVG picture:
 * one column of names per lane, and curved lines from each name to what it leads to. There
 * are no boxes. Pointing at a name, or giving it the keyboard focus, shows the paths through
 * it: what it leads to, what leads to it, and the lines between them. A click keeps them
 * shown; a double click asks the owner to show the item on the map.
 *
 * The first column is written against its right border, with a dot where its lines start.
 * The last column starts with a dot where its lines end. A column between them is written
 * over a thin rule from which its lines leave on both sides, so that a path through it
 * reads as one stroke.
 *
 * The picture is built through `SvgNode`: real DOM elements in the viewer, or `SvgText`
 * nodes that give the markup of a file (`paths-export.ts`). Every text from the map is set
 * with `textContent`. Nothing is ever parsed as markup.
 */
import { linkCaption } from "../core/conditions";
import { safeHref } from "../core/href";
import type { LinkTable } from "../core/links";
import { type PathsModel, pathsThrough } from "../core/paths";
import { truncateToWidth } from "../core/text";
import { labelOf, type MapIndex } from "../core/tree";
import type { MapLink } from "../core/types";
import type { SvgNode } from "./svg-text";

/** Space around the picture, and the room of the column headings. */
const MARGIN_PX = 24;
const HEADING_PX = 34;
/** Height of one row of the column with the most items. */
const ROW_PX = 30;
const FONT_PX = 13;
/** Estimated width of one character, as a share of the font size. */
const CHAR_WIDTH_SHARE = 0.6;
/** The narrowest and the widest a column of names can be. */
const MIN_COLUMN_PX = 90;
const MAX_COLUMN_PX = 320;
/** Room between two columns, for the curves. */
const GAP_PX = 150;
/** Distance between a dot and the name beside it. */
const DOT_GAP_PX = 12;
const DOT_RADIUS_PX = 3;
/** How far the name of a middle column stands above its rule. */
const RULE_DROP_PX = 9;
/** Room for the mark of a link to a web address, after a name. */
const OUT_MARK_PX = 18;
/** The name of the lane of the items that have no lane. */
const NO_LANE = "Other";

/** What the picture shows, besides the model. */
export interface PathsTexts {
  /** The name of every item. */
  labels: string[];
  /** A sentence for the tooltip and for screen readers, per item. May be empty. */
  details: string[];
  /** The web address of every item that has a safe one, else null. */
  hrefs: Array<string | null>;
  /** What every line stands for, for its tooltip. */
  edgeTitles: string[];
}

/** Everything needed to draw the paths. */
export interface PathsViewInput extends PathsTexts {
  model: PathsModel;
  /** The name of the container, for screen readers. */
  title: string;
  /** The item whose paths are shown from the start, or null. */
  pinned?: number | null;
  /** Called when the reader keeps the paths of an item shown, or lets them go (null). */
  onPin?(item: number | null): void;
  /** Called when the reader asks to see an item on the map. */
  onChoose?(item: number): void;
}

/** The texts of a paths picture, from the map. */
export function describePaths(
  index: MapIndex,
  links: LinkTable,
  source: readonly MapLink[],
  model: PathsModel,
): PathsTexts {
  const nameOf = (item: number) => labelOf(index.nodes[model.items[item]!.node]!);
  return {
    labels: model.items.map((_, item) => nameOf(item)),
    details: model.items.map((item) => index.nodes[item.node]!.summary ?? ""),
    hrefs: model.items.map((item) => safeHref(index.nodes[item.node]!.url)),
    edgeTitles: model.edges.map((edge) => {
      // The captions of the links behind the line, each once.
      const captions = new Set<string>();
      for (const link of edge.links) {
        const written = source[links.original[link]!];
        const caption = written ? linkCaption(written) : "";
        if (caption !== "") captions.add(caption);
      }
      const what = captions.size > 0 ? `: ${[...captions].join(", ")}` : "";
      const count = edge.links.length > 1 ? ` (${edge.links.length} links)` : "";
      return `${nameOf(edge.from)} to ${nameOf(edge.to)}${what}${count}`;
    }),
  };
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
export function buildPathsView<T extends SvgNode<T>>(
  input: PathsViewInput,
  create: (name: string) => T,
): T {
  const svg = (name: string, attributes: Record<string, string | number> = {}): T => {
    const element = create(name);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
    return element;
  };
  const { model } = input;
  const columns = model.columns.length;
  const last = columns - 1;
  const interactive = input.onPin !== undefined || input.onChoose !== undefined;

  // The width of each column: its longest name or its heading, within limits.
  const rowsOf = new Array<number>(columns).fill(0);
  const widthOf = model.columns.map((name) => (name || NO_LANE).length);
  model.items.forEach((item, position) => {
    rowsOf[item.column] = Math.max(rowsOf[item.column]!, item.row + 1);
    widthOf[item.column] = Math.max(widthOf[item.column]!, [...input.labels[position]!].length);
  });
  const hasHref = input.hrefs.some((href) => href !== null);
  const columnWidth = widthOf.map((characters) =>
    Math.min(MAX_COLUMN_PX, Math.max(MIN_COLUMN_PX, characters * FONT_PX * CHAR_WIDTH_SHARE)),
  );
  // Where the lines of a column arrive (`into`) and where they leave it (`out`).
  const into: number[] = [];
  const out: number[] = [];
  let x = MARGIN_PX;
  for (let column = 0; column < columns; column++) {
    if (column === 0) {
      into.push(x);
      out.push(x + columnWidth[column]! + DOT_GAP_PX);
    } else if (column === last) {
      into.push(x);
      out.push(x + DOT_GAP_PX + columnWidth[column]! + (hasHref ? OUT_MARK_PX : 0));
    } else {
      into.push(x);
      out.push(x + columnWidth[column]!);
    }
    x = out[column]! + GAP_PX;
  }
  const width = out[last]! + MARGIN_PX;
  const top = MARGIN_PX + HEADING_PX;
  const tallest = Math.max(1, ...rowsOf);
  const areaHeight = tallest * ROW_PX;
  const height = top + areaHeight + MARGIN_PX / 2;
  /** The height of an item: the items of a column share the height of the tallest column. */
  const yOf = (item: number) => {
    const { column, row } = model.items[item]!;
    return top + ((row + 0.5) * areaHeight) / Math.max(1, rowsOf[column]!);
  };

  const root = svg("svg", {
    width,
    height,
    viewBox: `0 0 ${width} ${height}`,
    role: "group",
    "aria-label": `Paths through ${input.title}`,
  });

  // The headings of the columns.
  model.columns.forEach((name, column) => {
    const heading = svg("text", {
      class: "heading",
      x:
        column === 0
          ? out[0]! - DOT_GAP_PX
          : column === last
            ? into[column]! + DOT_GAP_PX
            : into[column]!,
      y: MARGIN_PX + 8,
      "text-anchor": column === 0 ? "end" : "start",
    });
    heading.textContent = fit(name || NO_LANE, columnWidth[column]!);
    root.append(heading);
  });

  // The lines lie under the names.
  const edgeLayer = svg("g", { class: "edges" });
  const edgeElements = model.edges.map((edge, position) => {
    const x0 = out[model.items[edge.from]!.column]!;
    const x1 = into[model.items[edge.to]!.column]!;
    const y0 = yOf(edge.from);
    const y1 = yOf(edge.to);
    const middle = (x0 + x1) / 2;
    const path = svg("path", {
      class: "edge",
      // A curve that leaves and arrives level, like the stroke of a pen between two lines.
      d: `M${x0},${y0} C${middle},${y0} ${middle},${y1} ${x1},${y1}`,
    });
    const title = svg("title");
    title.textContent = input.edgeTitles[position] ?? "";
    path.append(title);
    return path;
  });
  root.append(edgeLayer);

  let pinned = input.pinned ?? null;
  let pointed: number | null = null;

  const itemElements = model.items.map((item, position) => {
    const y = yOf(position);
    const label = input.labels[position]!;
    const detail = input.details[position] ?? "";
    const place = item.column === 0 ? "first" : item.column === last ? "last" : "middle";
    const group = svg("g", { class: `item ${place}` });
    const title = svg("title");
    title.textContent = detail === "" ? label : `${label}. ${detail}`;
    group.append(title);
    // A place to point at that covers the whole row of the name, not only its letters.
    const left = item.column === 0 ? into[0]! : into[item.column]! - (place === "last" ? 4 : 0);
    group.append(
      svg("rect", {
        class: "hit",
        x: left,
        y: y - ROW_PX / 2 + 2,
        width: out[item.column]! - left + (place === "first" ? 4 : 0),
        height: ROW_PX - 4,
        rx: 4,
      }),
    );
    const text = svg("text", { class: "label" });
    text.textContent = fit(label, columnWidth[item.column]!);
    if (place === "first") {
      text.setAttribute("x", String(out[0]! - DOT_GAP_PX));
      text.setAttribute("y", String(y));
      text.setAttribute("text-anchor", "end");
      group.append(svg("circle", { class: "dot", cx: out[0]!, cy: y, r: DOT_RADIUS_PX }));
    } else if (place === "last") {
      text.setAttribute("x", String(into[item.column]! + DOT_GAP_PX));
      text.setAttribute("y", String(y));
      group.append(
        svg("circle", { class: "dot", cx: into[item.column]!, cy: y, r: DOT_RADIUS_PX }),
      );
    } else {
      // A name between two columns stands on a rule that joins the lines of both sides.
      text.setAttribute("x", String(into[item.column]!));
      text.setAttribute("y", String(y - RULE_DROP_PX));
      group.append(
        svg("path", { class: "rule", d: `M${into[item.column]!},${y} H${out[item.column]!}` }),
      );
    }
    group.append(text);

    const href = input.hrefs[position];
    if (href) {
      // A mark after the name that opens the item's web address.
      const shown = [...(text.textContent ?? "")].length * FONT_PX * CHAR_WIDTH_SHARE;
      // After the name; before it for a name that is written against its right border.
      const start =
        place === "first"
          ? out[0]! - DOT_GAP_PX - shown - OUT_MARK_PX
          : (place === "last" ? into[item.column]! + DOT_GAP_PX : into[item.column]!) + shown + 6;
      const link = svg("a", { href, target: "_blank", rel: "noopener noreferrer", class: "out" });
      const mark = svg("text", {
        x: start,
        y: place === "middle" ? y - RULE_DROP_PX : y,
        "aria-label": `Open the page of ${label}`,
      });
      mark.textContent = "↗";
      link.append(mark);
      // Opening the page is not a choice of the item.
      link.addEventListener("click", (event) => event.stopPropagation());
      link.addEventListener("dblclick", (event) => event.stopPropagation());
      group.append(link);
    }

    if (interactive) {
      group.setAttribute("tabindex", "0");
      group.setAttribute("role", "button");
      group.setAttribute("aria-label", detail === "" ? label : `${label}. ${detail}`);
      const pin = () => {
        pinned = pinned === position ? null : position;
        input.onPin?.(pinned);
        paint();
      };
      const point = (item: number | null) => {
        pointed = item;
        paint();
      };
      group.addEventListener("pointerenter", () => point(position));
      group.addEventListener("pointerleave", () => point(null));
      group.addEventListener("focus", () => point(position));
      group.addEventListener("blur", () => point(null));
      group.addEventListener("click", pin);
      group.addEventListener("dblclick", () => input.onChoose?.(position));
      group.addEventListener("keydown", (event) => {
        const key = (event as KeyboardEvent).key;
        if (key !== "Enter" && key !== " ") return;
        event.preventDefault();
        // Enter shows the item on the map; Space keeps its paths shown.
        if (key === "Enter" && input.onChoose) input.onChoose(position);
        else pin();
      });
    }
    root.append(group);
    return { group, place };
  });

  /** Shows the paths of the item that is pointed at, else of the one that is kept. */
  function paint(): void {
    const active = pointed ?? pinned;
    const through = active === null ? null : pathsThrough(model, active);
    itemElements.forEach(({ group, place }, position) => {
      const on = through?.items[position] ? " on" : "";
      const kept = position === pinned ? " pinned" : "";
      group.setAttribute("class", `item ${place}${on}${kept}`);
      if (interactive) group.setAttribute("aria-pressed", String(position === pinned));
    });
    const lit: T[] = [];
    edgeElements.forEach((path, position) => {
      const on = through?.edges[position] === 1;
      path.setAttribute("class", on ? "edge on" : "edge");
      if (on) lit.push(path);
    });
    // In the page, the lines of the paths move to the end of their layer, so they lie over
    // the others. (Appending an element that is in the page already moves it.)
    if (interactive) edgeLayer.append(...lit);
  }

  // The first drawing: quiet lines first, the lines of the kept paths over them.
  const kept = pinned === null ? null : pathsThrough(model, pinned);
  edgeLayer.append(...edgeElements.filter((_, position) => kept?.edges[position] !== 1));
  edgeLayer.append(...edgeElements.filter((_, position) => kept?.edges[position] === 1));
  itemElements.forEach(({ group, place }, position) => {
    const on = kept?.items[position] ? " on" : "";
    group.setAttribute("class", `item ${place}${on}${position === pinned ? " pinned" : ""}`);
    if (interactive) group.setAttribute("aria-pressed", String(position === pinned));
  });
  edgeElements.forEach((path, position) => {
    if (kept?.edges[position] === 1) path.setAttribute("class", "edge on");
  });
  return root;
}

/** The colours and fonts that the picture needs: CSS variables in the viewer, values in a file. */
export interface PathsStyleValues {
  accent: string;
  font: string;
  /** The font size, with its unit. */
  small: string;
}

/**
 * The style rules of the picture.
 *
 * @param scope The selector of the SVG element, so the rules touch nothing else.
 */
export function pathsCss(scope: string, value: PathsStyleValues): string {
  return `${scope} { font: ${value.small} ${value.font}; }
${scope} text { dominant-baseline: middle; fill: currentColor; }
${scope} .heading { font-weight: 600; }
${scope} .edge, ${scope} .rule { fill: none; stroke: currentColor; stroke-opacity: 0.2; stroke-width: 1.25; }
${scope} .edge.on, ${scope} .item.on .rule { stroke: ${value.accent}; stroke-opacity: 1; stroke-width: 1.75; }
${scope} .label { fill-opacity: 0.72; }
${scope} .dot { fill: currentColor; fill-opacity: 0.5; }
${scope} .item.on .label { fill: ${value.accent}; fill-opacity: 1; }
${scope} .item.on .dot { fill: ${value.accent}; fill-opacity: 1; }
${scope} .item.pinned .label { font-weight: 600; }
${scope} .hit { fill: none; pointer-events: all; }
${scope} .out text { fill-opacity: 0.55; }`;
}
