import { expect, test } from "bun:test";
import type { LinkMarks } from "../../src/core/links";
import { buildSequence, overviewDepth } from "../../src/core/sequence";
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
  expect(sequence.steps[0]).toEqual({ number: 1, from: 0, to: 1, link: 1 });
  expect(sequence.deepest).toBe(2);
});

test("with a level limit, a deep end takes part as its container", () => {
  const map = shop();
  const sequence = buildSequence(buildIndex(map), map.links!, marksOf(map), 0);
  expect(names(map, sequence.participants)).toEqual(["web", "api", "bank"]);
  // The call between two classes of one service becomes a call inside that participant.
  expect(sequence.steps[1]).toEqual({ number: 2, from: 1, to: 1, link: 2 });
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
