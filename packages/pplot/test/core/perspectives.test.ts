import { expect, test } from "bun:test";
import { hiddenKindsOf, readPerspectives } from "../../src/core/perspectives";
import { validateMap } from "../../src/core/validate";
import { n } from "../fixtures";

const hasNode = (id: string) => id === "shop" || id === "shop/api";

test("a perspective is read with its defaults", () => {
  const { perspectives, problems } = readPerspectives([{ id: " plain " }], hasNode);
  expect(problems).toEqual([]);
  expect(perspectives).toEqual([
    {
      id: "plain",
      label: "plain",
      description: "",
      tags: [],
      conditions: [],
      rules: [],
      hiddenKinds: [],
      onlyKinds: null,
      focus: null,
      sequence: false,
      arrows: null,
      paths: null,
      reach: null,
      matrix: null,
    },
  ]);
  expect(readPerspectives(undefined, hasNode)).toEqual({ perspectives: [], problems: [] });
});

test("every field of a perspective is read", () => {
  const { perspectives, problems } = readPerspectives(
    [
      {
        id: "pay",
        label: "Paying",
        description: "From the page to the bank.",
        tags: [" scenario / pay ", 5, ""],
        hiddenKinds: ["uses", 7],
        focus: "shop/api",
        sequence: true,
        arrows: "processes",
        paths: "shop",
        matrix: "shop",
      },
    ],
    hasNode,
  );
  expect(problems).toEqual([]);
  expect(perspectives[0]).toMatchObject({
    label: "Paying",
    description: "From the page to the bank.",
    tags: ["scenario/pay"],
    hiddenKinds: ["uses"],
    focus: "shop/api",
    sequence: true,
    arrows: "processes",
    paths: "shop",
    matrix: "shop",
  });
});

test("what cannot be used is reported and left out", () => {
  const { perspectives, problems } = readPerspectives(
    [
      null,
      { label: "no id" },
      { id: "a" },
      { id: "a", label: "again" },
      { id: "b", tags: "x", hiddenKinds: 5, focus: "nowhere" },
      {
        id: "c",
        onlyKinds: ["calls"],
        hiddenKinds: ["uses"],
        focus: 9,
        arrows: "few",
        paths: "gone",
      },
    ],
    hasNode,
  );
  expect(perspectives.map((perspective) => perspective.id)).toEqual(["a", "b", "c"]);
  expect(perspectives[1]).toMatchObject({ tags: [], hiddenKinds: [], focus: null });
  expect(perspectives[2]).toMatchObject({ onlyKinds: ["calls"], hiddenKinds: null, arrows: null });
  expect(perspectives[2]!.paths).toBeNull();
  expect(problems).toHaveLength(10);
  expect(readPerspectives({ id: "x" }, hasNode).problems).toEqual([
    '"perspectives" must be a list.',
  ]);
});

test("the hidden kinds are the written ones, or everything outside the only kinds", () => {
  const [hide, only] = readPerspectives(
    [
      { id: "hide", hiddenKinds: ["uses", ""] },
      { id: "only", onlyKinds: ["calls", ""] },
    ],
    hasNode,
  ).perspectives;
  const kinds = ["calls", "reads", "uses"];
  expect(hiddenKindsOf(hide!, kinds)).toEqual(["uses", ""]);
  // "" stands for links without a kind: here they are among the kinds to show.
  expect(hiddenKindsOf(only!, kinds)).toEqual(["reads", "uses"]);
  const strict = readPerspectives([{ id: "s", onlyKinds: ["reads"] }], hasNode).perspectives[0]!;
  expect(hiddenKindsOf(strict, kinds)).toEqual(["calls", "uses", ""]);
});

test("a map reports its unusable perspectives as warnings and stays usable", () => {
  const result = validateMap({
    version: 1,
    nodes: [n("shop")],
    perspectives: [{ id: "ok", focus: "shop" }, { id: "bad", focus: "gone" }, {}],
  });
  expect(result.ok).toBe(true);
  expect(result.problems.map((p) => p.code)).toEqual(["bad-perspective", "bad-perspective"]);
});

test("a perspective can ask what a node reaches, or for the path to another node", () => {
  const { perspectives, problems } = readPerspectives(
    [
      { id: "impact", reach: { node: "shop/api", direction: "upstream", depth: 2 } },
      { id: "way", reach: { node: "shop/api", to: "shop" } },
      { id: "plain", reach: { node: "shop" } },
      { id: "gone", reach: { node: "nowhere" } },
      { id: "no-end", reach: { node: "shop", to: "nowhere" } },
      { id: "odd", reach: { node: "shop", direction: "sideways" } },
      { id: "text", reach: "shop" },
    ],
    hasNode,
  );
  expect(perspectives.map((perspective) => perspective.reach)).toEqual([
    { node: "shop/api", direction: "upstream", depth: 2, to: null },
    { node: "shop/api", direction: "both", depth: 0, to: "shop" },
    { node: "shop", direction: "both", depth: 0, to: null },
    null,
    null,
    null,
    null,
  ]);
  expect(problems).toEqual([
    'The perspective "gone": "reach" names a node that does not exist. It is ignored.',
    'The perspective "no-end": "reach" names a second node ("to") that does not exist. It is ignored.',
    'The perspective "odd": "direction" of "reach" must be one of: both, downstream, upstream. It is ignored.',
    'The perspective "text": "reach" must be written as { node: <id> }. It is ignored.',
  ]);
});

test("the matrix of a node that does not exist is reported and left out", () => {
  const { perspectives, problems } = readPerspectives(
    [
      { id: "ok", matrix: "shop" },
      { id: "gone", matrix: "nowhere" },
    ],
    hasNode,
  );
  expect(perspectives.map((perspective) => perspective.matrix)).toEqual(["shop", null]);
  expect(problems).toEqual([
    'The perspective "gone" shows the matrix of a node that does not exist. It is ignored.',
  ]);
});

test("a perspective can put rules in focus, by their ids", () => {
  const { perspectives, problems } = readPerspectives(
    [
      { id: "breaks", rules: [" own-table ", "", "no-cycles"] },
      { id: "odd", rules: "own-table" },
    ],
    hasNode,
  );
  expect(perspectives.map((perspective) => perspective.rules)).toEqual([
    ["own-table", "no-cycles"],
    [],
  ]);
  expect(problems).toEqual(['"rules" of the perspective "odd" must be a list. It is ignored.']);
});
