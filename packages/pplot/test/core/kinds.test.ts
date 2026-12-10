import { expect, test } from "bun:test";
import { BUILT_IN_KINDS, kindOf, resolveKinds } from "../../src/core/kinds";
import { n } from "../fixtures";

test("built-in table has the twenty-three kinds", () => {
  expect(Object.keys(BUILT_IN_KINDS).sort()).toEqual([
    "area",
    "choice",
    "class",
    "database",
    "external",
    "file",
    "final",
    "folder",
    "function",
    "group",
    "host",
    "initial",
    "module",
    "network",
    "note",
    "person",
    "port",
    "queue",
    "service",
    "state",
    "system",
    "table",
    "topic",
  ]);
});

test("every built-in kind differs from every other in mark, tone or surface", () => {
  // The map key tells kinds apart by these three; colour alone is never enough.
  const looks = Object.values(BUILT_IN_KINDS).map((k) => `${k.mark} ${k.tone} ${k.surface}`);
  expect(new Set(looks).size).toBe(looks.length);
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
    shape: "card",
  });
});

test("a custom kind without extends inherits from group", () => {
  const { kinds } = resolveKinds({ thing: { tone: "teal" } });
  expect(kinds.get("thing")).toEqual({
    name: "thing",
    mark: "square",
    tone: "teal",
    surface: "card",
    shape: "card",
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
  expect(kinds.get("x")).toEqual({
    name: "x",
    mark: "square",
    tone: "amber",
    surface: "card",
    shape: "card",
  });
});

test("an unknown kind falls back by role", () => {
  const { kinds } = resolveKinds();
  expect(kindOf(kinds, n("a", { kind: "nope" }), true).name).toBe("group");
  expect(kindOf(kinds, n("a", { kind: "nope" }), false).name).toBe("note");
  expect(kindOf(kinds, n("a"), true).name).toBe("group");
  expect(kindOf(kinds, n("a", { kind: "service" }), false).name).toBe("service");
});

test("a chain of fifty thousand kinds is resolved quickly and without a stack overflow", () => {
  const custom: Record<string, { extends?: string; tone?: "teal" }> = { k0: { tone: "teal" } };
  for (let i = 1; i < 50_000; i++) custom[`k${i}`] = { extends: `k${i - 1}` };
  // Listed deepest first, which is the worst order for a recursive resolver.
  const reversed = Object.fromEntries(Object.entries(custom).reverse());
  const started = performance.now();
  const { kinds, problems } = resolveKinds(reversed);
  expect(performance.now() - started).toBeLessThan(1500);
  expect(problems).toEqual([]);
  expect(kinds.get("k49999")!.tone).toBe("teal");
});

test("a long cycle is reported once per member", () => {
  const custom: Record<string, { extends: string }> = {};
  for (let i = 0; i < 2000; i++) custom[`c${i}`] = { extends: `c${(i + 1) % 2000}` };
  const { kinds, problems } = resolveKinds(custom);
  expect(problems).toHaveLength(2000);
  expect(problems.every((p) => p.code === "kind-cycle")).toBe(true);
  expect(kinds.get("c7")!.mark).toBe("square");
});

test("unknown field values and redefined built-in kinds are reported and ignored", () => {
  const { kinds, problems } = resolveKinds({
    // biome-ignore lint/suspicious/noExplicitAny: the test passes values that the types forbid
    odd: { tone: "pink", surface: "__proto__", mark: 7 } as any,
    service: { tone: "amber" },
    // biome-ignore lint/suspicious/noExplicitAny: the test passes values that the types forbid
    broken: "text" as any,
  });
  expect(problems.map((p) => p.code)).toEqual([
    "bad-kind",
    "bad-kind",
    "bad-kind",
    "bad-kind",
    "bad-kind",
  ]);
  expect(kinds.get("odd")).toEqual({
    name: "odd",
    mark: "square",
    tone: "gray",
    surface: "card",
    shape: "card",
  });
  expect(kinds.get("service")!.tone).toBe("teal");
  expect(kinds.has("broken")).toBe(false);
});

test("a kind takes its shape from the kind it extends, and can set its own", () => {
  const { kinds, problems } = resolveKinds({
    schema: { extends: "database" },
    view: { extends: "table", shape: "card" },
    odd: { shape: "star" } as never,
  });
  expect(kinds.get("schema")!.shape).toBe("cylinder");
  expect(kinds.get("view")!.shape).toBe("card");
  expect(kinds.get("odd")!.shape).toBe("card");
  expect(problems.map((p) => p.code)).toEqual(["bad-kind"]);
  expect(BUILT_IN_KINDS.file!.shape).toBe("document");
  expect(BUILT_IN_KINDS.topic!.shape).toBe("pill");
  expect(BUILT_IN_KINDS.external!.shape).toBe("dashed");
});
