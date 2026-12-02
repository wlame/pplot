/**
 * The menu that opens from a separator of the breadcrumb line.
 *
 * It lists the items inside one container. An item that has items inside can open them as
 * the next column, and so on down the tree: the reader opens the menu with one click and
 * reaches any item with one more. Each level is a column with its own scroll bar, side by
 * side, so that a long list or a deep tree is never cut off.
 *
 * Every text from the map is set with `textContent`. Nothing is parsed as markup.
 */

/** What the menu needs from the element that owns it. */
export interface CrumbMenuHost {
  /** The items directly inside a node, in display order. */
  childrenOf(node: number): readonly number[];
  labelOf(node: number): string;
  /** Colour of the node's kind, for the small mark before its name. */
  colorOf(node: number): string;
  /** The reader chose an item. */
  choose(node: number): void;
  /** The menu was closed with the keyboard: the focus should go back to where it came from. */
  dismissed(): void;
}

/** A column lists at most this many items. A longer list ends with a note. */
const MAX_ROWS = 300;

export class CrumbMenu {
  /** The box that holds the columns. The owner places it and puts it into its tree. */
  readonly element: HTMLElement;
  readonly #host: CrumbMenuHost;
  /** The node whose items the first column lists, or null while the menu is closed. */
  #parent: number | null = null;

  constructor(host: CrumbMenuHost) {
    this.#host = host;
    this.element = document.createElement("div");
    this.element.className = "crumb-menu";
    this.element.hidden = true;
    this.element.addEventListener("keydown", (event) => this.#onKey(event));
  }

  /** The node whose items are listed, or null while the menu is closed. */
  get parent(): number | null {
    return this.#parent;
  }

  /** Opens the menu for the items inside `parent`, and puts the focus on the first one. */
  open(parent: number): void {
    this.#parent = parent;
    this.element.hidden = false;
    this.element.replaceChildren();
    this.#openColumn(0, parent, true);
  }

  close(): void {
    this.#parent = null;
    this.element.hidden = true;
    this.element.replaceChildren();
  }

  /** The columns that are open now. */
  #columns(): HTMLElement[] {
    return [...this.element.children] as HTMLElement[];
  }

  /**
   * Shows the items inside `parent` as the column at position `depth`. Columns at that
   * position and deeper are removed first.
   */
  #openColumn(depth: number, parent: number, focusFirst: boolean): void {
    for (const column of this.#columns().slice(depth)) column.remove();
    // Mark the row that this column belongs to, and unmark its neighbours.
    const before = this.#columns()[depth - 1];
    for (const row of before?.querySelectorAll<HTMLElement>(".row") ?? []) {
      const isOpen = row.dataset.node === String(parent);
      row.classList.toggle("open", isOpen);
      row.querySelector(".more")?.setAttribute("aria-expanded", String(isOpen));
    }

    const column = document.createElement("div");
    column.className = "column";
    column.setAttribute("role", "menu");
    column.setAttribute(
      "aria-label",
      depth === 0 ? "Items" : `Inside ${this.#host.labelOf(parent)}`,
    );
    const children = this.#host.childrenOf(parent);
    for (const node of children.slice(0, MAX_ROWS)) column.append(this.#row(node, depth));
    if (children.length > MAX_ROWS) {
      const note = document.createElement("div");
      note.className = "note";
      note.textContent = `and ${children.length - MAX_ROWS} more`;
      column.append(note);
    }
    this.element.append(column);
    // A new column may lie outside the box: bring it into sight.
    this.element.scrollLeft = this.element.scrollWidth;
    if (focusFirst) column.querySelector<HTMLElement>("button.go")?.focus();
  }

  /** One item: its name, which goes to the item, and a button for the items inside it. */
  #row(node: number, depth: number): HTMLElement {
    const row = document.createElement("div");
    row.className = "row";
    row.dataset.node = String(node);
    row.dataset.depth = String(depth);
    const label = this.#host.labelOf(node);
    const hasInside = this.#host.childrenOf(node).length > 0;

    const go = document.createElement("button");
    go.type = "button";
    go.className = "go";
    go.setAttribute("role", "menuitem");
    go.title = label;
    const mark = document.createElement("span");
    mark.className = "mark";
    mark.textContent = "●";
    mark.style.color = this.#host.colorOf(node);
    mark.setAttribute("aria-hidden", "true");
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = label;
    go.append(mark, name);
    go.addEventListener("click", () => this.#host.choose(node));
    row.append(go);

    if (hasInside) {
      const more = document.createElement("button");
      more.type = "button";
      more.className = "more";
      more.textContent = "›";
      more.setAttribute("role", "menuitem");
      more.setAttribute("aria-haspopup", "menu");
      more.setAttribute("aria-expanded", "false");
      more.setAttribute("aria-label", `Items inside ${label}`);
      more.addEventListener("click", () => this.#openColumn(depth + 1, node, true));
      row.append(more);
    }
    // Pointing at a row shows what is inside it, or closes the columns of another row.
    row.addEventListener("pointerenter", () => {
      if (row.classList.contains("open")) return;
      if (hasInside) this.#openColumn(depth + 1, node, false);
      else this.#closeFrom(depth + 1);
    });
    return row;
  }

  /** Removes the columns from a position on, and unmarks the row they belonged to. */
  #closeFrom(depth: number): void {
    for (const column of this.#columns().slice(depth)) column.remove();
    for (const row of this.#columns()[depth - 1]?.querySelectorAll<HTMLElement>(".row.open") ??
      []) {
      row.classList.remove("open");
      row.querySelector(".more")?.setAttribute("aria-expanded", "false");
    }
  }

  /**
   * Keys inside the menu: Up and Down move between items, Right opens the items inside,
   * Left goes back to the item that the column belongs to, Escape closes the menu.
   */
  #onKey(event: KeyboardEvent): void {
    const target = event.target as HTMLElement | null;
    const row = target?.closest<HTMLElement>(".row");
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      this.close();
      this.#host.dismissed();
      return;
    }
    if (!row) return;
    const depth = Number(row.dataset.depth);
    const node = Number(row.dataset.node);
    const rows = [...(row.parentElement?.querySelectorAll<HTMLElement>(".row") ?? [])];
    const at = rows.indexOf(row);
    const focusRow = (next: HTMLElement | null | undefined) =>
      next?.querySelector<HTMLElement>("button.go")?.focus();
    const moves: Record<string, () => void> = {
      ArrowDown: () => focusRow(rows[at + 1] ?? rows[0]),
      ArrowUp: () => focusRow(rows[at - 1] ?? rows[rows.length - 1]),
      Home: () => focusRow(rows[0]),
      End: () => focusRow(rows[rows.length - 1]),
      ArrowRight: () => {
        if (row.querySelector(".more")) this.#openColumn(depth + 1, node, true);
      },
      ArrowLeft: () => {
        if (depth === 0) return;
        const owner = this.#columns()[depth - 1]?.querySelector<HTMLElement>(".row.open");
        this.#closeFrom(depth);
        focusRow(owner);
      },
    };
    // `Object.hasOwn`: a key name such as "constructor" must not find a function here.
    if (!Object.hasOwn(moves, event.key)) return;
    event.preventDefault();
    // The map has keys of its own for the arrows; they must not act while the menu is used.
    event.stopPropagation();
    moves[event.key]!();
  }
}
