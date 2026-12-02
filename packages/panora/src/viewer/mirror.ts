/**
 * The screen-reader mirror: real DOM elements that describe what the canvas shows.
 *
 * A canvas is one picture; assistive technology cannot read it. The mirror is a tree widget
 * (`role="tree"`) that is invisible on screen but readable and focusable. It holds only the
 * items on the level of the keyboard cursor, not the whole map: each item says its level,
 * its position and the size of its level, which is what a screen reader needs to announce
 * "item 3 of 7, level 2". A map of ten thousand nodes therefore costs a handful of elements.
 */
import { ownerOf, STATUS_LABELS, statusOf } from "../core/status";
import { kindOf } from "../core/kinds";
import { childrenOf, labelOf, type MapIndex } from "../core/tree";
import type { ResolvedKind } from "../core/types";

/** At most this many items of one level are put in the DOM, centred on the cursor. */
const MAX_MIRROR_ITEMS = 200;

/** CSS that hides an element on screen but keeps it available to assistive technology. */
export const VISUALLY_HIDDEN =
  "position: absolute; inline-size: 1px; block-size: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap;";

export class TreeMirror {
  /** The tree widget. The element owner puts it into the shadow DOM. */
  readonly tree: HTMLElement;
  /** A polite live region: text put here is spoken without moving the focus. */
  readonly live: HTMLElement;

  constructor() {
    this.tree = document.createElement("div");
    this.tree.setAttribute("role", "tree");
    this.tree.setAttribute("part", "tree");
    this.tree.setAttribute("aria-label", "Map items");
    // The tree itself takes the Tab key while it has no item yet.
    this.tree.tabIndex = 0;
    this.live = document.createElement("div");
    this.live.setAttribute("aria-live", "polite");
    this.live.setAttribute("part", "announcer");
  }

  /** Says a sentence to screen-reader users. */
  announce(text: string): void {
    this.live.textContent = text;
  }

  /** Marks which item is selected, without rebuilding the tree (which would drop the focus). */
  setSelected(selected: number | null): void {
    for (const item of this.tree.children) {
      const isSelected = (item as HTMLElement).dataset.node === String(selected);
      item.setAttribute("aria-selected", String(isSelected));
    }
  }

  /** Empties the tree, for when there is no map. */
  clear(): void {
    this.tree.replaceChildren();
    this.tree.tabIndex = 0;
  }

  /**
   * Rebuilds the tree for the level of the cursor and returns the cursor's element.
   * All text is set with textContent or as attribute values, never as markup.
   */
  render(
    index: MapIndex,
    kinds: Map<string, ResolvedKind>,
    cursor: number,
    selected: number | null,
  ): HTMLElement {
    const siblings = childrenOf(index, index.parent[cursor]!);
    const position = siblings.indexOf(cursor);
    const start = Math.max(
      0,
      Math.min(position - MAX_MIRROR_ITEMS / 2, siblings.length - MAX_MIRROR_ITEMS),
    );
    const shown = siblings.slice(start, start + MAX_MIRROR_ITEMS);
    let cursorElement: HTMLElement | null = null;
    const items = shown.map((ix, offset) => {
      const node = index.nodes[ix]!;
      const inside = index.children[ix]!.length;
      const item = document.createElement("div");
      item.setAttribute("role", "treeitem");
      item.dataset.node = String(ix);
      item.setAttribute("aria-level", String(index.depth[ix]! + 1));
      item.setAttribute("aria-setsize", String(siblings.length));
      item.setAttribute("aria-posinset", String(start + offset + 1));
      item.setAttribute("aria-selected", String(ix === selected));
      // A container is announced as collapsed: its items are reached with the Right key.
      if (inside > 0) item.setAttribute("aria-expanded", "false");
      const parts = [labelOf(node), kindOf(kinds, node, inside > 0).name];
      if (inside > 0) parts.push(inside === 1 ? "1 item inside" : `${inside} items inside`);
      // The status is a colour on screen; here it is a word.
      const status = statusOf(node);
      if (status) parts.push(`status ${STATUS_LABELS[status].toLowerCase()}`);
      const owner = ownerOf(node);
      if (owner) parts.push(`owner ${owner.name}`);
      if (node.summary) parts.push(node.summary);
      item.textContent = parts.join(", ");
      // Roving focus: only the cursor's item is in the Tab order.
      item.tabIndex = ix === cursor ? 0 : -1;
      if (ix === cursor) cursorElement = item;
      return item;
    });
    this.tree.replaceChildren(...items);
    this.tree.tabIndex = -1;
    return cursorElement ?? this.tree;
  }
}
