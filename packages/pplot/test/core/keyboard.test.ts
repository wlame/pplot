import { expect, test } from "bun:test";
import {
  CURSOR_KEYS,
  HOTKEYS,
  hotkeyAction,
  KEY_HELP,
  type KeyAction,
  keyAction,
} from "../../src/core/keyboard";
import { buildIndex } from "../../src/core/tree";
import { shopMap } from "../fixtures";

// a(0) ── b(1) ── d(2)
//  └── c(3)
// e(4)
const index = buildIndex(shopMap());
const move = (to: number): KeyAction => ({ kind: "move", to });

test("without a cursor, a navigation key starts at the first top-level item", () => {
  expect(keyAction(index, null, "ArrowDown")).toEqual(move(0));
  expect(keyAction(index, null, "ArrowRight")).toEqual(move(0));
  expect(keyAction(index, null, "Enter")).toBeNull();
  expect(keyAction(buildIndex({ version: 1, nodes: [] }), null, "ArrowDown")).toBeNull();
});

test("down and up move between items on the same level and stop at the ends", () => {
  expect(keyAction(index, 0, "ArrowDown")).toEqual(move(4));
  expect(keyAction(index, 4, "ArrowUp")).toEqual(move(0));
  expect(keyAction(index, 4, "ArrowDown")).toBeNull();
  expect(keyAction(index, 0, "ArrowUp")).toBeNull();
  expect(keyAction(index, 1, "ArrowDown")).toEqual(move(3));
});

test("right goes into a container and left goes out", () => {
  expect(keyAction(index, 0, "ArrowRight")).toEqual(move(1));
  expect(keyAction(index, 1, "ArrowRight")).toEqual(move(2));
  expect(keyAction(index, 2, "ArrowRight")).toBeNull(); // nothing inside
  expect(keyAction(index, 2, "ArrowLeft")).toEqual(move(1));
  expect(keyAction(index, 0, "ArrowLeft")).toBeNull(); // already at the top
});

test("home and end jump to the first and last item of the level", () => {
  expect(keyAction(index, 3, "Home")).toEqual(move(1));
  expect(keyAction(index, 1, "End")).toEqual(move(3));
  expect(keyAction(index, 1, "Home")).toBeNull();
});

test("the other cursor keys select and clear", () => {
  expect(keyAction(index, 1, "Enter")).toEqual({ kind: "select" });
  expect(keyAction(index, 1, " ")).toEqual({ kind: "select" });
  expect(keyAction(index, 1, "Escape")).toEqual({ kind: "clear" });
  // The keys of the view are hotkeys, not cursor keys.
  expect(keyAction(index, null, "0")).toBeNull();
  expect(keyAction(index, 1, "+")).toBeNull();
  expect(keyAction(index, 1, "x")).toBeNull();
  expect(keyAction(index, 1, "Tab")).toBeNull();
});

// ---- Hotkeys -----------------------------------------------------------------------

test("Shift and an arrow key move the view; an arrow key alone is no hotkey", () => {
  expect(hotkeyAction("ArrowLeft", true)).toEqual({ kind: "pan", dx: -1, dy: 0 });
  expect(hotkeyAction("ArrowRight", true)).toEqual({ kind: "pan", dx: 1, dy: 0 });
  expect(hotkeyAction("ArrowUp", true)).toEqual({ kind: "pan", dx: 0, dy: -1 });
  expect(hotkeyAction("ArrowDown", true)).toEqual({ kind: "pan", dx: 0, dy: 1 });
  expect(hotkeyAction("ArrowDown", false)).toBeNull();
});

test("the keys of the view and of the panels", () => {
  expect(hotkeyAction("+", true)).toEqual({ kind: "zoom", direction: 1 });
  expect(hotkeyAction("=", false)).toEqual({ kind: "zoom", direction: 1 });
  expect(hotkeyAction("-", false)).toEqual({ kind: "zoom", direction: -1 });
  expect(hotkeyAction("0", false)).toEqual({ kind: "fit" });
  expect(hotkeyAction("f", false)).toEqual({ kind: "into" });
  expect(hotkeyAction("u", false)).toEqual({ kind: "up" });
  expect(hotkeyAction("Backspace", false)).toEqual({ kind: "up" });
  expect(hotkeyAction("/", false)).toEqual({ kind: "search" });
  expect(hotkeyAction("m", false)).toEqual({ kind: "map-key" });
  expect(hotkeyAction("p", false)).toEqual({ kind: "perspectives" });
  expect(hotkeyAction("3", false)).toEqual({ kind: "perspective", number: 3 });
  expect(hotkeyAction("s", false)).toEqual({ kind: "sequence" });
  expect(hotkeyAction("l", false)).toEqual({ kind: "paths" });
  expect(hotkeyAction("a", false)).toEqual({ kind: "arrows" });
  expect(hotkeyAction("x", false)).toEqual({ kind: "matrix" });
  expect(hotkeyAction(".", false)).toEqual({ kind: "perspective-step", direction: 1 });
  expect(hotkeyAction("<", true)).toEqual({ kind: "perspective-step", direction: -1 });
  expect(hotkeyAction("i", false)).toEqual({ kind: "reach" });
  expect(hotkeyAction("t", false)).toEqual({ kind: "path-to" });
  expect(hotkeyAction("[", false)).toEqual({ kind: "process", direction: -1 });
  expect(hotkeyAction("]", false)).toEqual({ kind: "process", direction: 1 });
  expect(hotkeyAction("?", true)).toEqual({ kind: "help" });
});

test("a letter is the same hotkey with Shift or Caps Lock, and other keys are none", () => {
  expect(hotkeyAction("F", true)).toEqual({ kind: "into" });
  expect(hotkeyAction("M", false)).toEqual({ kind: "map-key" });
  expect(hotkeyAction("z", false)).toBeNull();
  expect(hotkeyAction("Enter", false)).toBeNull();
  expect(hotkeyAction("Tab", false)).toBeNull();
  expect(hotkeyAction("F5", false)).toBeNull();
});

test("no key is both a cursor key and a hotkey, and no hotkey is written twice", () => {
  const seen = new Set<string>();
  for (const rule of HOTKEYS) {
    for (const key of rule.keys) {
      const name = `${rule.shift ? "Shift+" : ""}${key}`;
      expect(seen.has(name)).toBe(false);
      seen.add(name);
      if (!rule.shift) expect(CURSOR_KEYS.has(key)).toBe(false);
    }
  }
  // The list for the reader has a line for every kind of action.
  expect(KEY_HELP.length).toBeGreaterThanOrEqual(12);
  for (const line of KEY_HELP) {
    expect(line.keys).not.toBe("");
    expect(line.does).not.toBe("");
  }
});
