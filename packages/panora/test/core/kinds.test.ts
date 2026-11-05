import { expect, test } from "bun:test";
import { BUILT_IN_KINDS, kindOf, resolveKinds } from "../../src/core/kinds";
import { n } from "../fixtures";

test("built-in table has the seventeen kinds", () => {
  expect(Object.keys(BUILT_IN_KINDS).sort()).toEqual([
    "area",
    "class",
    "database",
    "external",
    "file",
    "folder",
    "function",
    "group",
    "host",
    "module",
    "network",
    "note",
    "port",
    "queue",
    "service",
    "table",
    "topic",
  ]);
});

test("every built-in kind has a distinct mark and tone pair or a distinct surface", () => {
  const seen = new Set<string>();
  for (const kind of Object.values(BUILT_IN_KINDS)) {
    const key = `${kind.mark}/${kind.tone}/${kind.surface}`;
    expect(seen.has(key)).toBe(false);
    seen.add(key);
  }
});

test("a custom kind inherits unset fields from the kind it extends", () => {
  const { kinds, problems } = resolveKinds({ saga: { extends: "class", mark: "triangle" } });
  expect(problems).toEqual([]);
  expect(kinds.get("saga")).toEqual({
    name: "saga",
    mark: "triangle",
    tone: "blue",
    surface: "card",
  });
});

test("a custom kind without extends inherits from group", () => {
  const { kinds } = resolveKinds({ thing: { tone: "teal" } });
  expect(kinds.get("thing")).toEqual({
    name: "thing",
    mark: "square",
    tone: "teal",
    surface: "card",
  });
});

test("an extends cycle is reported and both kinds fall back to group", () => {
  const { kinds, problems } = resolveKinds({ x: { extends: "y" }, y: { extends: "x" } });
  expect(problems.map((p) => p.code)).toEqual(["kind-cycle", "kind-cycle"]);
  expect(kinds.get("x")?.mark).toBe(BUILT_IN_KINDS.group!.mark);
});

test("extending an unknown kind is reported and falls back to group", () => {
  const { kinds, problems } = resolveKinds({ x: { extends: "nowhere", tone: "amber" } });
  expect(problems.map((p) => p.code)).toEqual(["unknown-kind"]);
  expect(kinds.get("x")).toEqual({ name: "x", mark: "square", tone: "amber", surface: "card" });
});

test("an unknown kind falls back by role", () => {
  const { kinds } = resolveKinds();
  expect(kindOf(kinds, n("a", { kind: "nope" }), true).name).toBe("group");
  expect(kindOf(kinds, n("a", { kind: "nope" }), false).name).toBe("note");
  expect(kindOf(kinds, n("a"), true).name).toBe("group");
  expect(kindOf(kinds, n("a", { kind: "service" }), false).name).toBe("service");
});
