import { expect, test } from "bun:test";
import type { ValidationResult } from "../../src/core/types";
import { validateMap } from "../../src/core/validate";
import { n, shopMap } from "../fixtures";

const codes = (r: ValidationResult) => r.problems.map((p) => p.code);

test("a valid map passes with no problems", () => {
  const r = validateMap(shopMap());
  expect(r.ok).toBe(true);
  expect(r.problems).toEqual([]);
});

test.each([
  [null],
  ["text"],
  [{ version: 1 }],
  [{ version: 1, nodes: {} }],
  [{ version: 1, nodes: [42] }],
  [{ version: 1, nodes: [], links: "no" }],
])("a malformed document %p is rejected as bad-shape", (input) => {
  const r = validateMap(input);
  expect(r.ok).toBe(false);
  expect(codes(r)).toContain("bad-shape");
});

test("version 2 is unsupported", () => {
  expect(codes(validateMap({ version: 2, nodes: [] }))).toEqual(["unsupported-version"]);
});

test("structural errors are reported with the node id", () => {
  const r = validateMap({
    version: 1,
    nodes: [n("a"), n("a"), n("b c"), { id: "x/y", parentId: "x" }, { id: "q", parentId: "a" }],
  });
  expect(r.ok).toBe(false);
  expect(r.problems.map((p) => [p.code, p.nodeId])).toEqual([
    ["duplicate-id", "a"],
    ["bad-id", "b c"],
    ["missing-parent", "x/y"],
    ["id-path-mismatch", "q"],
  ]);
});

test("a non-string id is a bad-id error", () => {
  const r = validateMap({ version: 1, nodes: [{ id: 7 }] });
  expect(codes(r)).toEqual(["bad-id"]);
});

test("a parent cycle is reported and validation terminates", () => {
  const r = validateMap({
    version: 1,
    nodes: [
      { id: "a", parentId: "b" },
      { id: "b", parentId: "a" },
    ],
  });
  expect(r.ok).toBe(false);
  expect(codes(r)).toContain("parent-cycle");
});

test("link problems: unknown end is an error, undrawable link is a warning", () => {
  const m = shopMap();
  m.links = [
    { from: "a", to: "zzz" },
    { from: "a", to: "a/b/d" },
    { from: "e", to: "e" }, // a loop: drawable
  ];
  const r = validateMap(m);
  expect(r.problems.map((p) => [p.severity, p.code, p.linkIndex])).toEqual([
    ["error", "unknown-link-end", 0],
    ["warning", "link-not-drawable", 1],
  ]);
});

test("unknown kind and bad weight are warnings and the map stays usable", () => {
  const r = validateMap({ version: 1, nodes: [n("a", { kind: "nope", weight: -3 })] });
  expect(r.ok).toBe(true);
  expect(codes(r).sort()).toEqual(["bad-weight", "unknown-kind"]);
});

test("a custom kind declared in the map is known", () => {
  const r = validateMap({
    version: 1,
    kinds: { saga: { extends: "class" } },
    nodes: [n("a", { kind: "saga" })],
  });
  expect(r.problems).toEqual([]);
});

test("a copy of an unknown node, of itself or of a node around it is a warning", () => {
  const r = validateMap({
    version: 1,
    nodes: [
      n("a"),
      n("a/b", { parentId: "a", instanceOf: "a" }),
      n("c", { instanceOf: "c" }),
      n("d", { instanceOf: "nope" }),
      n("e", { instanceOf: "a/b" }),
    ],
  });
  expect(r.ok).toBe(true);
  expect(r.problems.filter((p) => p.code === "bad-instance").map((p) => p.nodeId)).toEqual([
    "a/b",
    "c",
    "d",
  ]);
});

test("an unknown arrow mode is a warning, and the map stays usable", () => {
  const r = validateMap({ version: 1, nodes: [n("a")], arrows: "some" });
  expect(r.ok).toBe(true);
  expect(codes(r)).toEqual(["bad-arrows"]);
  expect(validateMap({ version: 1, nodes: [n("a")], arrows: "processes" }).problems).toEqual([]);
});

test("every message names the id it is about", () => {
  const r = validateMap({ version: 1, nodes: [n("dup"), n("dup")] });
  expect(r.problems[0]!.message).toContain("dup");
});

test("hostile input does not throw or hang", () => {
  expect(validateMap({ version: 1, nodes: [n("__proto__"), n("constructor")] }).ok).toBe(true);
  const big = { version: 1, nodes: Array.from({ length: 50_000 }, (_, i) => n(`n${i}`)) };
  const started = performance.now();
  expect(validateMap(big).ok).toBe(true);
  expect(performance.now() - started).toBeLessThan(2000);
});
