import { expect, test } from "bun:test";
import { truncateToWidth } from "../../src/core/text";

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
