import { expect, test } from "bun:test";
import type { LinkMarks } from "../../src/core/links";
import { buildSequence, overviewDepth, placeBlocks, readBlocks } from "../../src/core/sequence";
import { buildIndex } from "../../src/core/tree";
import type { CompiledMap } from "../../src/core/types";
import { n } from "../fixtures";

/** A shop with two services; the scenario goes through classes inside them. */
function shop(): CompiledMap {
  return {
    version: 1,
    nodes: [
      n("web"),
      n("api"),
      n("api/Controller"),
      n("api/Service"),
      n("bank"),
      n("bank/core"),
      n("bank/core/Ledger"),
    ],
    links: [
      { from: "api/Controller", to: "bank/core/Ledger", step: 3 },
      { from: "web", to: "api/Controller", step: 1 },
      { from: "api/Controller", to: "api/Service", step: 2 },
      { from: "api/Service", to: "bank", step: 2 },
      { from: "web", to: "bank" }, // marked, but without a step number
      { from: "web", to: "api", step: 9 }, // has a step number, but is not marked
    ],
  };
}

/** Marks the first five links, with the step numbers written in the map. */
function marksOf(map: CompiledMap): LinkMarks {
  const links = map.links ?? [];
  return {
    flags: Uint8Array.from(links, (_, position) => (position < 5 ? 1 : 0)),
    steps: Float64Array.from(links, (link) => link.step ?? 0),
  };
}

const names = (map: CompiledMap, participants: number[]) =>
  participants.map((ix) => map.nodes[ix]!.id);

test("steps are in the order of their numbers, and participants in the order they appear", () => {
  const map = shop();
  const sequence = buildSequence(buildIndex(map), map.links!, marksOf(map));
  expect(sequence.steps.map((step) => step.number)).toEqual([1, 2, 2, 3]);
  // Calls with the same number keep their written order.
  expect(sequence.steps.map((step) => step.link)).toEqual([1, 2, 3, 0]);
  expect(names(map, sequence.participants)).toEqual([
    "web",
    "api/Controller",
    "api/Service",
    "bank",
    "bank/core/Ledger",
  ]);
  expect(sequence.steps[0]).toMatchObject({ number: 1, from: 0, to: 1, link: 1 });
  expect(sequence.deepest).toBe(2);
});

test("with a level limit, a deep end takes part as its container", () => {
  const map = shop();
  const sequence = buildSequence(buildIndex(map), map.links!, marksOf(map), 0);
  expect(names(map, sequence.participants)).toEqual(["web", "api", "bank"]);
  // The call between two classes of one service becomes a call inside that participant.
  expect(sequence.steps[1]).toMatchObject({ number: 2, from: 1, to: 1, link: 2 });
  const middle = buildSequence(buildIndex(map), map.links!, marksOf(map), 1);
  expect(names(map, middle.participants)).toContain("bank/core");
});

test("a limit outside the range is brought into it, and no steps give an empty sequence", () => {
  const map = shop();
  const index = buildIndex(map);
  expect(buildSequence(index, map.links!, marksOf(map), 99).participants).toHaveLength(5);
  expect(buildSequence(index, map.links!, marksOf(map), -3).participants).toHaveLength(3);
  const none: LinkMarks = { flags: new Uint8Array(6), steps: new Float64Array(6) };
  expect(buildSequence(index, map.links!, none)).toEqual({
    participants: [],
    steps: [],
    rows: [],
    groups: [],
    activations: [],
    deepest: 0,
  });
});

test("the overview level is the coarsest one with at least two participants", () => {
  const map = shop();
  expect(overviewDepth(buildIndex(map), map.links!, marksOf(map))).toBe(0);
  // Everything inside one system: the level below the system is the overview.
  const nested: CompiledMap = {
    version: 1,
    nodes: [n("sys"), n("sys/a"), n("sys/a/X"), n("sys/b"), n("sys/b/Y")],
    links: [{ from: "sys/a/X", to: "sys/b/Y", step: 1 }],
  };
  const marks = { flags: Uint8Array.of(1), steps: Float64Array.of(1) };
  expect(overviewDepth(buildIndex(nested), nested.links!, marks)).toBe(1);
  // All steps inside one item: only the exact level has two participants.
  const inner: CompiledMap = {
    version: 1,
    nodes: [n("sys"), n("sys/X"), n("sys/Y")],
    links: [{ from: "sys/X", to: "sys/Y", step: 1 }],
  };
  expect(overviewDepth(buildIndex(inner), inner.links!, marks)).toBe(1);
});

// ---- Returns ---------------------------------------------------------------------

/** Builds a flat sequence from steps written as "from>to", with optional return and async. */
function flat(calls: Array<{ call: string; returns?: string; async?: boolean }>) {
  const ids = [...new Set(calls.flatMap(({ call }) => call.split(">")))];
  const map: CompiledMap = {
    version: 1,
    nodes: ids.map((id) => n(id)),
    links: calls.map(({ call, returns, async }, position) => {
      const [from, to] = call.split(">") as [string, string];
      return { from, to, step: position + 1, returns, async };
    }),
  };
  const marks: LinkMarks = {
    flags: new Uint8Array(calls.length).fill(1),
    steps: Float64Array.from(calls, (_, position) => position + 1),
  };
  const sequence = buildSequence(buildIndex(map), map.links!, marks);
  // Each row as text: "A>B" for a call, "A<B" for the return of that call.
  return sequence.rows.map((row) => {
    const step = sequence.steps[row.step]!;
    const [from, to] = [ids[step.from]!, ids[step.to]!];
    return row.isReturn ? `${from}<${to}` : `${from}>${to}`;
  });
}

test("a callee returns after the calls it makes itself", () => {
  expect(
    flat([
      { call: "web>api", returns: "201" },
      { call: "api>db" },
      { call: "api>bank", returns: "code" },
    ]),
  ).toEqual(["web>api", "api>db", "api>bank", "api<bank", "web<api"]);
});

test("nested calls return from the inside out, and a call from elsewhere ends the work", () => {
  expect(
    flat([
      { call: "a>b", returns: "" },
      { call: "b>c", returns: "" },
      { call: "c>d", returns: "" },
      { call: "a>e", returns: "" },
    ]),
  ).toEqual(["a>b", "b>c", "c>d", "c<d", "b<c", "a<b", "a>e", "a<e"]);
});

test("what happens behind a call that does not wait does not delay the return", () => {
  expect(
    flat([
      { call: "web>api", returns: "accepted" },
      { call: "api>topic", async: true },
      { call: "topic>mailer" },
    ]),
  ).toEqual(["web>api", "api>topic", "web<api", "topic>mailer"]);
  // Without the mark, the reader would be told that the caller waits for the mailer.
  expect(
    flat([
      { call: "web>api", returns: "accepted" },
      { call: "api>topic" },
      { call: "topic>mailer" },
    ]),
  ).toEqual(["web>api", "api>topic", "topic>mailer", "web<api"]);
});

test("a call without a return, and a call inside one participant, get no return row", () => {
  expect(flat([{ call: "a>b" }, { call: "b>b", returns: "x" }])).toEqual(["a>b", "b>b"]);
});

// ---- Activation bars -------------------------------------------------------------

/** The bars of a flat sequence as text: "name rows first-last" and "+depth" when nested. */
function bars(calls: Array<{ call: string; returns?: string; async?: boolean }>) {
  const ids = [...new Set(calls.flatMap(({ call }) => call.split(">")))];
  const map: CompiledMap = {
    version: 1,
    nodes: ids.map((id) => n(id)),
    links: calls.map(({ call, returns, async }, position) => {
      const [from, to] = call.split(">") as [string, string];
      return { from, to, step: position + 1, returns, async };
    }),
  };
  const marks: LinkMarks = {
    flags: new Uint8Array(calls.length).fill(1),
    steps: Float64Array.from(calls, (_, position) => position + 1),
  };
  const sequence = buildSequence(buildIndex(map), map.links!, marks);
  return sequence.activations.map(
    (bar) =>
      `${ids[sequence.participants[bar.column]!]} ${bar.firstRow}-${bar.lastRow}` +
      (bar.depth > 0 ? ` +${bar.depth}` : ""),
  );
}

test("a callee is busy from the call to its return", () => {
  // Rows: web>api, api>db, api>bank, api<bank, web<api.
  expect(
    bars([
      { call: "web>api", returns: "201" },
      { call: "api>db" },
      { call: "api>bank", returns: "code" },
    ]),
  ).toEqual(["api 0-4", "db 1-1", "bank 2-3"]);
});

test("without a return, a bar ends at the last call of the callee's work", () => {
  // Rows: a>b, b>c, c>d, a>e. The work of b ends with c>d; e does nothing more.
  expect(bars([{ call: "a>b" }, { call: "b>c" }, { call: "c>d" }, { call: "a>e" }])).toEqual([
    "b 0-2",
    "c 1-2",
    "d 2-2",
    "e 3-3",
  ]);
});

test("a call back into a busy participant gets a bar inside its bar", () => {
  // Rows: a>b, b>c, c>b, then the returns of c>b, b>c and a>b. b is still busy for a when c
  // calls it back, so the second bar of b lies inside the first.
  expect(
    bars([
      { call: "a>b", returns: "" },
      { call: "b>c", returns: "" },
      { call: "c>b", returns: "" },
    ]),
  ).toEqual(["b 0-5", "c 1-4", "b 2-3 +1"]);
});

test("a call that does not wait does not keep its caller busy, and a self call has no bar", () => {
  // Rows: web>api, api>topic, web<api, topic>mailer, mailer>mailer. The topic waits for the
  // mailer, so the mailer's own call is still part of the topic's work.
  expect(
    bars([
      { call: "web>api", returns: "accepted" },
      { call: "api>topic", async: true },
      { call: "topic>mailer" },
      { call: "mailer>mailer" },
    ]),
  ).toEqual(["api 0-2", "topic 1-4", "mailer 3-4"]);
});

// ---- Blocks ----------------------------------------------------------------------

test("blocks are read defensively from a tag", () => {
  const blocks = readBlocks({
    id: "s",
    blocks: [
      { kind: "loop", label: "for each", first: 2, last: 3 },
      { kind: "maybe", first: 1, last: 1 }, // unknown kind
      { kind: "optional", first: 3, last: 2 }, // ends before it starts
      { kind: "optional", first: 1.5, last: 2 }, // not a whole step number
      {
        kind: "alternative",
        first: 1,
        last: 4,
        branches: [{ first: 1 }, { first: 9 }, 5, { first: 3, label: "else" }],
      },
      7,
    ] as never,
  });
  expect(blocks).toEqual([
    { kind: "loop", label: "for each", first: 2, last: 3 },
    {
      kind: "alternative",
      first: 1,
      last: 4,
      branches: [{ first: 1 }, { first: 3, label: "else" }],
    },
  ]);
  expect(readBlocks({ id: "s" })).toEqual([]);
});

/** A sequence of four calls of the tag "s": web>api (returns), api>bank, api>mail, web>log. */
function blockSequence() {
  const map: CompiledMap = {
    version: 1,
    nodes: [n("web"), n("api"), n("bank"), n("mail"), n("log")],
    links: [
      { from: "web", to: "api", step: 1, returns: "ok", tags: ["s"] },
      { from: "api", to: "bank", step: 2, tags: ["s"] },
      { from: "api", to: "mail", step: 3, tags: ["s"] },
      { from: "web", to: "log", step: 4, tags: ["s"] },
    ],
  };
  const marks: LinkMarks = {
    flags: new Uint8Array(4).fill(1),
    steps: Float64Array.of(1, 2, 3, 4),
  };
  const sequence = buildSequence(buildIndex(map), map.links!, marks);
  return { map, sequence };
}

test("a block covers the rows and the columns of its steps, and knows its branches", () => {
  const { map, sequence } = blockSequence();
  // Rows: web>api, api>bank, api>mail, web<api, web>log.
  const [block] = placeBlocks(sequence, map.links!, [
    {
      tag: "s",
      block: {
        kind: "parallel",
        first: 2,
        last: 3,
        branches: [{ first: 2 }, { first: 3, label: "b" }],
      },
    },
  ]);
  expect(block).toEqual({
    kind: "parallel",
    label: "",
    firstRow: 1,
    lastRow: 2,
    firstColumn: 1,
    lastColumn: 3,
    depth: 0,
    branches: [
      { row: 1, label: "" },
      { row: 2, label: "b" },
    ],
  });
});

test("a block takes the return of its steps, nests inside an outer block, and needs its tag", () => {
  const { map, sequence } = blockSequence();
  const placed = placeBlocks(sequence, map.links!, [
    { tag: "s", block: { kind: "optional", label: "if new", first: 1, last: 3 } },
    { tag: "s", block: { kind: "loop", first: 2, last: 2 } },
    { tag: "other", block: { kind: "loop", first: 4, last: 4 } }, // no step carries the tag
  ]);
  expect(placed).toHaveLength(2);
  // The return of step 1 (row 3) is inside the first block.
  expect(placed[0]).toMatchObject({ firstRow: 0, lastRow: 3, firstColumn: 0, depth: 0 });
  expect(placed[1]).toMatchObject({ firstRow: 1, lastRow: 1, depth: 1 });
});

// ---- Groups ----------------------------------------------------------------------

test("below the group level, participants of one container are neighbours in a group", () => {
  const map: CompiledMap = {
    version: 1,
    nodes: [n("web"), n("api"), n("api/A"), n("api/B"), n("bank"), n("bank/Ledger")],
    links: [
      { from: "web", to: "api/A", step: 1 },
      { from: "api/A", to: "bank/Ledger", step: 2 },
      { from: "bank/Ledger", to: "api/B", step: 3 },
    ],
  };
  const marks: LinkMarks = { flags: Uint8Array.of(1, 1, 1), steps: Float64Array.of(1, 2, 3) };
  const index = buildIndex(map);
  const grouped = buildSequence(index, map.links!, marks, null, 0);
  // "api/B" appears last in the story, but it stands next to "api/A".
  expect(names(map, grouped.participants)).toEqual(["web", "api/A", "api/B", "bank/Ledger"]);
  expect(grouped.groups.map((g) => [map.nodes[g.node]!.id, g.first, g.last])).toEqual([
    ["api", 1, 2],
    ["bank", 3, 3], // one member, but it is not the container itself
  ]);
  expect(grouped.steps.map((step) => [step.from, step.to])).toEqual([
    [0, 1],
    [1, 3],
    [3, 2],
  ]);
  // At the group level itself, and without a group level, there are no groups.
  expect(buildSequence(index, map.links!, marks, 0, 0).groups).toEqual([]);
  const plain = buildSequence(index, map.links!, marks);
  expect(plain.groups).toEqual([]);
  expect(names(map, plain.participants)).toEqual(["web", "api/A", "bank/Ledger", "api/B"]);
});
