import { expect, test } from "bun:test";
import {
  buildTagTree,
  carriesChosen,
  isChosen,
  marksOfTags,
  normalizeTag,
  tagsOf,
} from "../../src/core/tags";
import { buildIndex } from "../../src/core/tree";
import type { CompiledMap } from "../../src/core/types";
import { n } from "../fixtures";

function tagged(): CompiledMap {
  return {
    version: 1,
    tags: [{ id: "scenario/pay", label: "Customer pays" }, { id: "scenario" }],
    nodes: [n("a", { tags: ["team/back", "zone"] }), n("b", { tags: ["team/front"] }), n("c")],
    links: [
      { from: "a", to: "b", tags: ["scenario/pay"] },
      { from: "b", to: "c" },
    ],
  };
}

test("a tag is brought into its plain form", () => {
  expect(normalizeTag(" team / back ")).toBe("team/back");
  expect(normalizeTag("/a//b/")).toBe("a/b");
  expect(normalizeTag(" / ")).toBe("");
  expect(normalizeTag(5)).toBe("");
  expect(tagsOf({ tags: ["x", " x ", 3, "", "y/z"] })).toEqual(["x", "y/z"]);
  expect(tagsOf({ tags: "x" })).toEqual([]);
});

test("the tree holds declared tags first, then used tags, with their parents", () => {
  const tree = buildTagTree(tagged());
  expect(tree.tags.map((t) => t.id)).toEqual([
    "scenario",
    "scenario/pay",
    "team",
    "team/back",
    "team/front",
    "zone",
  ]);
  expect(tree.top.map((ix) => tree.tags[ix]!.id)).toEqual(["scenario", "team", "zone"]);
  const pay = tree.tags[tree.ixById.get("scenario/pay")!]!;
  expect(pay.label).toBe("Customer pays");
  expect(pay.depth).toBe(1);
  expect(tree.tags[pay.parent]!.id).toBe("scenario");
  // A parent counts everything that carries a tag below it, once.
  const team = tree.tags[tree.ixById.get("team")!]!;
  expect([team.nodeCount, team.linkCount]).toEqual([2, 0]);
  expect(tree.tags[tree.ixById.get("scenario")!]!.linkCount).toBe(1);
});

test("declarations that cannot be used are ignored", () => {
  const map = { ...tagged(), tags: [null, 5, { id: "" }, { id: "ok", label: 7 }] } as unknown;
  const tree = buildTagTree(map as CompiledMap);
  expect(tree.ixById.has("ok")).toBe(true);
  expect(tree.tags[tree.ixById.get("ok")!]!.label).toBe("ok");
  expect(buildTagTree({ version: 1, nodes: [n("a")] }).tags).toEqual([]);
});

test("a chosen tag covers the tags below it, not the tags above or beside it", () => {
  const chosen = new Set(["team"]);
  expect(isChosen("team", chosen)).toBe(true);
  expect(isChosen("team/back/core", chosen)).toBe(true);
  expect(isChosen("teams", chosen)).toBe(false);
  expect(isChosen("team", new Set(["team/back"]))).toBe(false);
  expect(carriesChosen({ tags: ["zone", "team/back"] }, chosen)).toBe(true);
  expect(carriesChosen({ tags: ["zone"] }, chosen)).toBe(false);
  expect(carriesChosen({ tags: ["zone"] }, new Set())).toBe(false);
});

test("tags on nodes mark nodes; tags on links mark the links and their ends", () => {
  const map = tagged();
  const index = buildIndex(map);
  const team = marksOfTags(index, map, new Set(["team"]));
  expect(team.nodes).toEqual([0, 1]);
  expect(team.links).toBeNull();
  const pay = marksOfTags(index, map, new Set(["scenario"]));
  expect(pay.nodes).toEqual([0, 1]);
  expect([...pay.links!]).toEqual([1, 0]);
});
