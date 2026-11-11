import { expect, test } from "bun:test";
import { KEY_ZOOM_FACTOR, type KeyAction, keyAction } from "../../src/core/keyboard";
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

test("the other keys select, clear, fit and zoom", () => {
  expect(keyAction(index, 1, "Enter")).toEqual({ kind: "select" });
  expect(keyAction(index, 1, " ")).toEqual({ kind: "select" });
  expect(keyAction(index, 1, "Escape")).toEqual({ kind: "clear" });
  expect(keyAction(index, null, "0")).toEqual({ kind: "fit" });
  expect(keyAction(index, 1, "+")).toEqual({ kind: "zoom", factor: KEY_ZOOM_FACTOR });
  expect(keyAction(index, 1, "-")).toEqual({ kind: "zoom", factor: 1 / KEY_ZOOM_FACTOR });
  expect(keyAction(index, 1, "x")).toBeNull();
  expect(keyAction(index, 1, "Tab")).toBeNull();
});
