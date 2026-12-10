/**
 * The outline panel: the whole tree of the map as an indented list that folds and unfolds.
 *
 * Each row is a node: a fold button for a container, the kind's mark and the name, and how
 * many links come in and go out. For the row in focus, arcs in the right margin join it to
 * the rows it is linked with (see `rowLinks` in `core/outline.ts`). Choosing a row tells the
 * owner, which flies the map there. The panel only draws what the owner gives it; it keeps
 * no state of the map itself.
 *
 * Every text from the map is set with `textContent`. Nothing is parsed as markup.
 */
import type { OutlineRow, RowLink } from "../core/outline";
import { SVG_NS } from "./sequence-view";

/** What the owner gives the panel for one drawing. */
export interface OutlineState {
  rows: readonly OutlineRow[];
  /** True when the tree had more rows than are shown. */
  truncated: boolean;
  labelOf(node: number): string;
  colorOf(node: number): string;
  /** Links into and out of each node, by node index. */
  incoming: Int32Array;
  outgoing: Int32Array;
  selected: number | null;
  /** The nodes on the path to the item in the centre of the map's view. */
  here: ReadonlySet<number>;
  /** The row whose arcs are drawn, or null. */
  focus: number | null;
  arcs: readonly RowLink[];
  /** The text of the filter field. */
  filter: string;
}

/** What the panel asks of its owner. */
export interface OutlineHost {
  /** Fold or unfold a container's row. */
  toggle(node: number): void;
  /** The reader chose a row: show that item on the map. */
  choose(node: number): void;
  /** The text of the filter changed. */
  filter(text: string): void;
  close(): void;
}

/** Width of the margin in which the arcs are drawn, in pixels. */
const ARC_GUTTER_PX = 44;
/** The farthest an arc bows out: the rest of the margin holds its count. */
const ARC_REACH_PX = 24;
/** Indentation per level, in pixels. */
const INDENT_PX = 14;

export class OutlineView {
  /** The panel. The owner places it. */
  readonly element: HTMLElement;
  readonly #host: OutlineHost;
  readonly #filter: HTMLInputElement;
  readonly #body: HTMLElement;
  readonly #list: HTMLUListElement;
  readonly #note: HTMLElement;
  /** The rows of the last drawing, for the keyboard. */
  #rows: readonly OutlineRow[] = [];
  /** The row that has the keyboard focus, kept across drawings. */
  #focused: number | null = null;
  /** True while the keyboard focus is in the list, so a new drawing can give it back. */
  #listHasFocus = false;

  constructor(host: OutlineHost) {
    this.#host = host;
    this.element = document.createElement("section");
    this.element.setAttribute("part", "outline");
    this.element.setAttribute("aria-label", "Outline of the map");
    this.element.hidden = true;

    const head = document.createElement("div");
    head.className = "head";
    const title = document.createElement("h3");
    title.textContent = "Outline";
    this.#filter = document.createElement("input");
    this.#filter.type = "search";
    this.#filter.placeholder = "Filter by name";
    this.#filter.setAttribute("aria-label", "Show only the items whose name contains");
    this.#filter.addEventListener("input", () => host.filter(this.#filter.value));
    const close = document.createElement("button");
    close.type = "button";
    close.className = "close";
    close.textContent = "×";
    close.setAttribute("aria-label", "Close the outline");
    close.addEventListener("click", () => host.close());
    head.append(title, this.#filter, close);

    this.#body = document.createElement("div");
    this.#body.className = "body";
    this.#list = document.createElement("ul");
    this.#list.setAttribute("role", "tree");
    this.#list.setAttribute("aria-label", "Items of the map");
    this.#list.addEventListener("keydown", (event) => this.#onKey(event));
    this.#list.addEventListener("focusin", () => {
      this.#listHasFocus = true;
    });
    this.#list.addEventListener("focusout", (event) => {
      if (!this.#list.contains(event.relatedTarget as Node | null)) this.#listHasFocus = false;
    });
    this.#note = document.createElement("div");
    this.#note.className = "note";
    this.#body.append(this.#list);
    this.element.append(head, this.#body, this.#note);
  }

  /** Draws the rows and the arcs. Keeps the scroll position and the keyboard focus. */
  render(state: OutlineState): void {
    this.#rows = state.rows;
    if (this.#filter.value !== state.filter) this.#filter.value = state.filter;
    // Replacing the rows removes the focused button; the focus is given back afterwards.
    const hadFocus = this.#listHasFocus;
    // The row that takes the Tab key: the focused one, else the selected one, else the first.
    const shown = new Set(state.rows.map((row) => row.node));
    const tabRow =
      (this.#focused !== null && shown.has(this.#focused) ? this.#focused : null) ??
      (state.selected !== null && shown.has(state.selected) ? state.selected : null) ??
      state.rows[0]?.node ??
      null;
    this.#list.replaceChildren(...state.rows.map((row) => this.#row(row, state, tabRow)));
    this.#note.textContent = state.truncated
      ? "The tree has more rows than are shown. Use the filter."
      : state.rows.length === 0 && state.filter !== ""
        ? "No item has this name."
        : "";
    this.#note.hidden = this.#note.textContent === "";
    this.#drawArcs(state);
    if (hadFocus && tabRow !== null) this.#buttonOf(tabRow)?.focus({ preventScroll: true });
  }

  /** One row: fold button, name with its mark, link counts. */
  #row(row: OutlineRow, state: OutlineState, tabRow: number | null): HTMLLIElement {
    const { node } = row;
    const item = document.createElement("li");
    item.className = "row";
    item.dataset.node = String(node);
    item.setAttribute("role", "treeitem");
    item.setAttribute("aria-level", String(row.depth + 1));
    if (row.hasChildren) item.setAttribute("aria-expanded", String(row.expanded));
    item.setAttribute("aria-selected", String(node === state.selected));
    item.classList.toggle("selected", node === state.selected);
    item.classList.toggle("focus", node === state.focus);
    item.classList.toggle("here", state.here.has(node));
    item.style.paddingInlineStart = `${row.depth * INDENT_PX}px`;

    const fold = document.createElement("button");
    fold.type = "button";
    fold.className = "fold";
    fold.tabIndex = -1;
    if (row.hasChildren) {
      fold.textContent = row.expanded ? "▾" : "▸";
      fold.setAttribute("aria-label", row.expanded ? "Fold" : "Unfold");
      fold.addEventListener("click", () => this.#host.toggle(node));
    } else {
      fold.disabled = true;
      fold.setAttribute("aria-hidden", "true");
    }

    const name = document.createElement("button");
    name.type = "button";
    name.className = "name";
    name.tabIndex = node === tabRow ? 0 : -1;
    const label = state.labelOf(node);
    name.title = label;
    const mark = document.createElement("span");
    mark.className = "mark";
    mark.textContent = "●";
    mark.style.color = state.colorOf(node);
    mark.setAttribute("aria-hidden", "true");
    const text = document.createElement("span");
    text.className = "text";
    text.textContent = label;
    name.append(mark, text);
    name.addEventListener("click", () => {
      this.#focused = node;
      this.#host.choose(node);
    });
    name.addEventListener("focus", () => {
      this.#focused = node;
    });

    item.append(fold, name);
    const into = state.incoming[node] ?? 0;
    const out = state.outgoing[node] ?? 0;
    if (into + out > 0) {
      const counts = document.createElement("span");
      counts.className = "counts";
      counts.textContent = [into > 0 ? `${into} in` : "", out > 0 ? `${out} out` : ""]
        .filter(Boolean)
        .join(" · ");
      counts.title = `${into} links come in, ${out} go out`;
      item.append(counts);
    }
    return item;
  }

  /**
   * The arcs of the row in focus, in the right margin: one per other row, bowed out further
   * the further apart the rows are, with a head where the links arrive and their count.
   */
  #drawArcs(state: OutlineState): void {
    this.#body.querySelector("svg.arcs")?.remove();
    if (state.focus === null || state.arcs.length === 0) return;
    const middleOf = (node: number): number | null => {
      const row = this.#list.querySelector<HTMLElement>(`li[data-node="${node}"]`);
      return row ? row.offsetTop + row.offsetHeight / 2 : null;
    };
    const from = middleOf(state.focus);
    if (from === null) return;
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("class", "arcs");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("width", String(ARC_GUTTER_PX));
    svg.setAttribute("height", String(Math.max(this.#list.scrollHeight, 1)));
    for (const arc of state.arcs) {
      const to = middleOf(arc.row);
      if (to === null) continue;
      const reach = Math.min(ARC_REACH_PX, 6 + Math.abs(to - from) * 0.2);
      const path = document.createElementNS(SVG_NS, "path");
      path.setAttribute("d", `M 2 ${from} C ${reach} ${from}, ${reach} ${to}, 2 ${to}`);
      path.setAttribute("class", "arc");
      path.dataset.row = String(arc.row);
      svg.append(path);
      // Heads where links arrive: at the other row for outgoing links, at the focus for incoming.
      const head = (y: number) => {
        const tip = document.createElementNS(SVG_NS, "path");
        tip.setAttribute("d", `M 2 ${y} l 6 -3.5 l 0 7 z`);
        tip.setAttribute("class", "head");
        svg.append(tip);
      };
      if (arc.outgoing > 0) head(to);
      if (arc.incoming > 0) head(from);
      const count = document.createElementNS(SVG_NS, "text");
      count.setAttribute("x", String(ARC_REACH_PX + 4));
      // Level with the row it belongs to, so each count is read with its row.
      count.setAttribute("y", String(to));
      count.setAttribute("class", "count");
      count.textContent = String(arc.outgoing + arc.incoming);
      svg.append(count);
    }
    this.#body.append(svg);
  }

  /** The name button of a row, if the row is shown. */
  #buttonOf(node: number): HTMLButtonElement | null {
    return this.#list.querySelector<HTMLButtonElement>(`li[data-node="${node}"] button.name`);
  }

  /**
   * Keys in the list: Up and Down move between rows, Right unfolds or goes to the first
   * child, Left folds or goes to the parent row, Home and End go to the first and last row,
   * Enter shows the item on the map. The map's own keys must not act on them.
   */
  #onKey(event: KeyboardEvent): void {
    const target = event.target as HTMLElement | null;
    const item = target?.closest<HTMLElement>("li.row");
    if (!item) return;
    const node = Number(item.dataset.node);
    const at = this.#rows.findIndex((row) => row.node === node);
    const row = this.#rows[at];
    if (!row) return;
    const go = (next: OutlineRow | undefined) => {
      if (!next) return;
      this.#focused = next.node;
      this.#buttonOf(next.node)?.focus();
    };
    const parentRow = () => {
      for (let i = at - 1; i >= 0; i--) if (this.#rows[i]!.depth < row.depth) return this.#rows[i];
      return undefined;
    };
    const moves: Record<string, () => void> = {
      ArrowDown: () => go(this.#rows[at + 1]),
      ArrowUp: () => go(this.#rows[at - 1]),
      Home: () => go(this.#rows[0]),
      End: () => go(this.#rows[this.#rows.length - 1]),
      ArrowRight: () => {
        if (!row.hasChildren) return;
        if (row.expanded) go(this.#rows[at + 1]);
        else this.#host.toggle(node);
      },
      ArrowLeft: () => {
        if (row.hasChildren && row.expanded) this.#host.toggle(node);
        else go(parentRow());
      },
      Enter: () => this.#host.choose(node),
      " ": () => this.#host.choose(node),
    };
    // `Object.hasOwn`: a key name such as "constructor" must not find a function here.
    if (!Object.hasOwn(moves, event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    moves[event.key]!();
  }
}
