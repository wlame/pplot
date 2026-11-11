/**
 * Keyboard rules: what a key does, given where the keyboard cursor is.
 *
 * The cursor is the item that keyboard navigation is on. It is separate from the selection:
 * arrow keys move the cursor, Enter selects the item under it. The rules follow the usual
 * tree pattern of desktop file browsers and of the ARIA "tree view" guideline.
 */
import { childrenOf, type MapIndex, ROOT } from "./tree";

/** What a key press asks for. */
export type KeyAction =
  | { kind: "move"; to: number }
  | { kind: "select" }
  | { kind: "clear" }
  | { kind: "fit" }
  | { kind: "zoom"; factor: number };

/** Zoom factor of the plus and minus keys. */
export const KEY_ZOOM_FACTOR = 1.6;

/**
 * Translates a key into an action, or null when the key means nothing here.
 *
 *   Down / Up      next / previous item on the same level
 *   Right          into the container: its first item
 *   Left           out: the container around the current item
 *   Home / End     first / last item on the same level
 *   Enter, Space   select the item
 *   Escape         clear the selection
 *   0              show the whole map
 *   + / -          zoom in / out
 *
 * @param cursor Node index of the cursor, or null when there is none yet.
 * @param key The `key` value of a keyboard event.
 */
export function keyAction(index: MapIndex, cursor: number | null, key: string): KeyAction | null {
  if (key === "Escape") return { kind: "clear" };
  if (key === "0") return { kind: "fit" };
  if (key === "+" || key === "=") return { kind: "zoom", factor: KEY_ZOOM_FACTOR };
  if (key === "-" || key === "_") return { kind: "zoom", factor: 1 / KEY_ZOOM_FACTOR };

  const navigation = ["ArrowDown", "ArrowUp", "ArrowRight", "ArrowLeft", "Home", "End"];
  if (cursor === null) {
    // No cursor yet: any navigation key starts at the first top-level item.
    const first = index.topLevel[0];
    return navigation.includes(key) && first !== undefined ? { kind: "move", to: first } : null;
  }
  if (key === "Enter" || key === " ") return { kind: "select" };

  const parent = index.parent[cursor]!;
  const siblings = childrenOf(index, parent);
  const position = siblings.indexOf(cursor);
  const moveTo = (to: number | undefined): KeyAction | null =>
    to === undefined || to === cursor ? null : { kind: "move", to };

  if (key === "ArrowDown") return moveTo(siblings[position + 1]);
  if (key === "ArrowUp") return moveTo(siblings[position - 1]);
  if (key === "Home") return moveTo(siblings[0]);
  if (key === "End") return moveTo(siblings[siblings.length - 1]);
  if (key === "ArrowRight") return moveTo(index.children[cursor]![0]);
  if (key === "ArrowLeft") return parent === ROOT ? null : { kind: "move", to: parent };
  return null;
}
