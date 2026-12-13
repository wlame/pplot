/**
 * Keyboard rules. There are two sets of keys.
 *
 * Cursor keys (`keyAction`) walk the items of the map. The cursor is the item that keyboard
 * navigation is on. It is separate from the selection: arrow keys move the cursor, Enter
 * selects the item under it. The rules follow the usual tree pattern of desktop file
 * browsers and of the ARIA "tree view" guideline.
 *
 * Hotkeys (`hotkeyAction`) act on the view and the panels: move, zoom, go up, open the map
 * key. They do not depend on the cursor. They are a table, and the list of keys that the
 * reader can open is made from the same table.
 */
import { childrenOf, type MapIndex, ROOT } from "./tree";

/** What a key press asks for. */
export type KeyAction = { kind: "move"; to: number } | { kind: "select" } | { kind: "clear" };

/** What a hotkey asks for. */
export type HotkeyAction =
  /** Move the view by one step. `dx` and `dy` are -1, 0 or 1: the direction the view goes. */
  | { kind: "pan"; dx: number; dy: number }
  /** Zoom in (`direction` 1) or out (-1) by one step. */
  | { kind: "zoom"; direction: 1 | -1 }
  | { kind: "fit" }
  | { kind: "up" }
  /** Fly into the item under the cursor, or the selected item. */
  | { kind: "into" }
  | { kind: "search" }
  | { kind: "map-key" }
  | { kind: "outline" }
  | { kind: "perspectives" }
  /** Switch to the perspective at this place in the menu, counted from 1. */
  | { kind: "perspective"; number: number }
  /** Switch to the perspective after (1) or before (-1) the one in use. */
  | { kind: "perspective-step"; direction: 1 | -1 }
  | { kind: "sequence" }
  /** Show the lanes of a container as paths, or go back to the map. */
  | { kind: "paths" }
  /** Show the links between the children of a container as a matrix, or go back to the map. */
  | { kind: "matrix" }
  /** Show what the item leads to and what leads to it, or go back. */
  | { kind: "reach" }
  /** Start to choose the other end of a path from the item. */
  | { kind: "path-to" }
  /** Switch to the next arrow mode: all arrows, processes only, no arrows. */
  | { kind: "arrows" }
  /** Choose the previous (-1) or next (1) process alone. */
  | { kind: "process"; direction: 1 | -1 }
  | { kind: "help" };

/** One row of the hotkey table. */
export interface HotkeyRule {
  /** The `key` values of the keyboard events that trigger the action. Letters in lower case. */
  keys: readonly string[];
  /** True when Shift must be held. Leave it out for keys that are characters. */
  shift?: boolean;
  action: HotkeyAction;
}

/** A group of keys as the reader sees it in the list of keys. */
export interface KeyHelp {
  /** How the keys are written: "Shift + arrows". */
  keys: string;
  does: string;
}

const pan = (key: string, dx: number, dy: number): HotkeyRule => ({
  keys: [key],
  shift: true,
  action: { kind: "pan", dx, dy },
});

/** Every hotkey. To add one, add a row here and a line in `KEY_HELP`. */
export const HOTKEYS: readonly HotkeyRule[] = [
  pan("ArrowLeft", -1, 0),
  pan("ArrowRight", 1, 0),
  pan("ArrowUp", 0, -1),
  pan("ArrowDown", 0, 1),
  { keys: ["+", "="], action: { kind: "zoom", direction: 1 } },
  { keys: ["-", "_"], action: { kind: "zoom", direction: -1 } },
  { keys: ["0"], action: { kind: "fit" } },
  { keys: ["f"], action: { kind: "into" } },
  { keys: ["u", "Backspace"], action: { kind: "up" } },
  { keys: ["/"], action: { kind: "search" } },
  { keys: ["m"], action: { kind: "map-key" } },
  { keys: ["o"], action: { kind: "outline" } },
  { keys: ["p"], action: { kind: "perspectives" } },
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map(
    (number): HotkeyRule => ({ keys: [String(number)], action: { kind: "perspective", number } }),
  ),
  { keys: ["s"], action: { kind: "sequence" } },
  { keys: ["l"], action: { kind: "paths" } },
  { keys: [".", ">"], action: { kind: "perspective-step", direction: 1 } },
  { keys: [",", "<"], action: { kind: "perspective-step", direction: -1 } },
  { keys: ["x"], action: { kind: "matrix" } },
  { keys: ["i"], action: { kind: "reach" } },
  { keys: ["t"], action: { kind: "path-to" } },
  { keys: ["a"], action: { kind: "arrows" } },
  { keys: ["["], action: { kind: "process", direction: -1 } },
  { keys: ["]"], action: { kind: "process", direction: 1 } },
  { keys: ["?"], action: { kind: "help" } },
];

/** The keys as they are listed for the reader, cursor keys included. */
export const KEY_HELP: readonly KeyHelp[] = [
  { keys: "Shift + arrows", does: "Move the view" },
  { keys: "+  −", does: "Zoom in and out" },
  { keys: "0", does: "Show the whole map" },
  { keys: "Arrows", does: "Go to the next item; Right goes into a container, Left goes out" },
  { keys: "Enter", does: "Select the item" },
  { keys: "F", does: "Fly into the item" },
  { keys: "U or Backspace", does: "Go up one level" },
  { keys: "Esc", does: "End a reach or a path, clear the selection, or go up one level" },
  { keys: "/", does: "Search" },
  { keys: "M", does: "Open or close the map key" },
  { keys: "O", does: "Open or close the outline of the whole map" },
  { keys: "P", does: "Go to the menu of perspectives" },
  { keys: "1 to 9", does: "Switch to that perspective" },
  { keys: "S", does: "Show the scenario as a sequence, or go back" },
  { keys: "L", does: "Show the lanes of a container as paths, or go back" },
  { keys: ",  .", does: "Switch to the previous or the next perspective" },
  { keys: "X", does: "Show the links inside a container as a matrix, or go back" },
  { keys: "I", does: "Show what the item leads to and what leads to it, or go back" },
  { keys: "T", does: "Find a path from the item: then choose the item at the other end" },
  { keys: "A", does: "Draw all arrows, only those of the chosen processes, or none" },
  { keys: "[  ]", does: "Choose the previous or the next process" },
  { keys: "?", does: "Show or hide this list" },
];

/** The keys that `keyAction` may act on. A hotkey handler leaves them to the cursor. */
export const CURSOR_KEYS: ReadonlySet<string> = new Set([
  "ArrowDown",
  "ArrowUp",
  "ArrowRight",
  "ArrowLeft",
  "Home",
  "End",
  "Enter",
  " ",
  "Escape",
]);

/**
 * Translates a key into a hotkey action, or null when the key is not a hotkey.
 *
 * @param key The `key` value of a keyboard event.
 * @param shift True when Shift is held.
 */
export function hotkeyAction(key: string, shift: boolean): HotkeyAction | null {
  // A letter is the same hotkey with and without Shift or Caps Lock.
  const pressed = key.length === 1 ? key.toLowerCase() : key;
  for (const rule of HOTKEYS) {
    if (!rule.keys.includes(pressed)) continue;
    // Arrows are hotkeys only with Shift: without it they move the cursor.
    if (rule.shift !== undefined && rule.shift !== shift) continue;
    return rule.action;
  }
  return null;
}

/**
 * Translates a key into an action, or null when the key means nothing here.
 *
 *   Down / Up      next / previous item on the same level
 *   Right          into the container: its first item
 *   Left           out: the container around the current item
 *   Home / End     first / last item on the same level
 *   Enter, Space   select the item
 *   Escape         clear the selection
 *
 * @param cursor Node index of the cursor, or null when there is none yet.
 * @param key The `key` value of a keyboard event.
 */
export function keyAction(index: MapIndex, cursor: number | null, key: string): KeyAction | null {
  if (key === "Escape") return { kind: "clear" };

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
