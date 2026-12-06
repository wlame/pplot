import { expect, test } from "bun:test";
import { truncateToWidth, wrapText } from "../../src/core/text";

/** A fake measure: every character is 10 px wide. */
const mono = (s: string) => [...s].length * 10;

test("text that fits is returned unchanged", () => {
  expect(truncateToWidth("Orders", 60, mono)).toBe("Orders");
});

test("long text is cut and ends with an ellipsis", () => {
  expect(truncateToWidth("Order service", 80, mono)).toBe("Order s…");
});

test("nothing is returned when even one character with an ellipsis does not fit", () => {
  expect(truncateToWidth("Orders", 15, mono)).toBe("");
  expect(truncateToWidth("Orders", 0, mono)).toBe("");
  expect(truncateToWidth("Orders", Number.NaN, mono)).toBe("");
  expect(truncateToWidth("", 100, mono)).toBe("");
});

test("a surrogate pair is never split", () => {
  expect(truncateToWidth("ab😀😀😀cd", 50, mono)).toBe("ab😀😀…");
});

test("a 5,000-character label needs few measurements", () => {
  let calls = 0;
  const out = truncateToWidth("x".repeat(5000), 200, (s) => {
    calls++;
    return mono(s);
  });
  expect(out).toBe(`${"x".repeat(19)}…`);
  expect(calls).toBeLessThan(40);
});

test("text is wrapped between words", () => {
  expect(wrapText("Creates and tracks orders", 110, 3, mono)).toEqual([
    "Creates and",
    "tracks",
    "orders",
  ]);
  expect(wrapText("Creates and tracks orders", 1000, 3, mono)).toEqual([
    "Creates and tracks orders",
  ]);
});

test("text that needs more lines than allowed ends with an ellipsis", () => {
  const lines = wrapText("one two three four five six", 80, 2, mono);
  expect(lines).toHaveLength(2);
  expect(lines[1]!.endsWith("…")).toBe(true);
  for (const line of lines) expect(mono(line)).toBeLessThanOrEqual(80);
});

test("a word wider than the line is shortened, and nothing is returned when nothing fits", () => {
  expect(wrapText("Supercalifragilistic word", 80, 3, mono)).toEqual(["Superca…", "word"]);
  expect(wrapText("word", 5, 3, mono)).toEqual([]);
  expect(wrapText("", 100, 3, mono)).toEqual([]);
  expect(wrapText("word", 100, 0, mono)).toEqual([]);
});
