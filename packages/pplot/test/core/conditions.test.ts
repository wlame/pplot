import { expect, test } from "bun:test";
import { conditionsOf, linkCaption, marksOfConditions } from "../../src/core/conditions";
import { flowProblems } from "../../src/core/layout/lanes";
import { buildIndex } from "../../src/core/tree";
import type { CompiledMap, MapLink, MapNode } from "../../src/core/types";
import { validateMap } from "../../src/core/validate";
import { n } from "../fixtures";

const links: MapLink[] = [
  { from: "router", to: "archive", when: "total > 1000" },
  { from: "router", to: "hot", when: "otherwise" },
  { from: "router", to: "audit", when: " total > 1000 " },
  { from: "hot", to: "report" },
];

test("the conditions of a map are listed in the order of first use, with their counts", () => {
  expect(conditionsOf(links)).toEqual([
    { text: "total > 1000", count: 2 },
    { text: "otherwise", count: 1 },
  ]);
  expect(conditionsOf([{ from: "a", to: "b", when: 3 as never }])).toEqual([
    { text: "3", count: 1 },
  ]);
});

test("chosen conditions mark their links and the ends of those links", () => {
  const map: CompiledMap = {
    version: 1,
    nodes: ["router", "archive", "hot", "audit", "report"].map((id) => n(id)),
    links,
  };
  const index = buildIndex(map);
  const marks = marksOfConditions(index, links, new Set(["total > 1000"]));
  expect([...marks.links!]).toEqual([1, 0, 1, 0]);
  expect(marks.nodes.map((ix) => map.nodes[ix]!.id).sort()).toEqual(["archive", "audit", "router"]);
  expect(marksOfConditions(index, links, new Set()).links).toBeNull();
});

test("a caption reads label [condition] for a flow and event [condition] / action for a transition", () => {
  const base = { from: "a", to: "b" };
  expect(linkCaption({ ...base, label: "writes", when: "large" })).toBe("writes [large]");
  expect(linkCaption({ ...base, event: "pay", when: "amount > 0", action: "reserve()" })).toBe(
    "pay [amount > 0] / reserve()",
  );
  expect(linkCaption({ ...base, event: "cancel" })).toBe("cancel");
  expect(linkCaption({ ...base, when: "late" })).toBe("[late]");
  expect(linkCaption({ ...base, protocol: "HTTP" })).toBe("HTTP");
  expect(linkCaption({ ...base, label: "x", protocol: "HTTP" })).toBe("x");
  expect(linkCaption(base)).toBe("");
});

// ---- Flows that go forward -----------------------------------------------------------

/** A pipeline with three stages; `extra` adds links. */
function pipeline(extra: MapLink[]): { nodes: MapNode[]; links: MapLink[] } {
  return {
    nodes: [
      { id: "p", layout: { lanes: ["In", "Work", "Out"], flow: "forward" } },
      { id: "p/src", parentId: "p", lane: "In" },
      { id: "p/job", parentId: "p", lane: "Work" },
      { id: "p/job/step", parentId: "p/job" },
      { id: "p/check", parentId: "p", lane: "Work" },
      { id: "p/sink", parentId: "p", lane: "Out" },
      { id: "p/free", parentId: "p" },
      { id: "outside" },
    ],
    links: extra,
  };
}

test("links to a later stage are fine, links back or within a stage are reported", () => {
  const { nodes, links } = pipeline([
    { from: "p/src", to: "p/job" }, // forward
    { from: "p/job/step", to: "p/sink" }, // forward, from a node inside a stage's child
    { from: "p/sink", to: "p/src" }, // back
    { from: "p/job", to: "p/check" }, // within one stage
    { from: "p/free", to: "p/src" }, // a child without a lane is not checked
    { from: "outside", to: "p/src" }, // an end outside the flow is not checked
  ]);
  expect(flowProblems(nodes, links)).toEqual([
    { linkIndex: 2, container: "p", fromLane: "Out", toLane: "In" },
    { linkIndex: 3, container: "p", fromLane: "Work", toLane: "Work" },
  ]);
  // Without `flow: forward` nothing is checked.
  const plain = nodes.map((node) =>
    node.id === "p" ? { id: "p", layout: { lanes: ["In"] } } : node,
  );
  expect(flowProblems(plain, links)).toEqual([]);
});

test("the validation of a map reports a link against the flow as a warning", () => {
  const { nodes, links } = pipeline([{ from: "p/sink", to: "p/src" }]);
  const result = validateMap({ version: 1, nodes, links });
  expect(result.ok).toBe(true);
  const problem = result.problems.find((p) => p.code === "flow-backward")!;
  expect(problem.severity).toBe("warning");
  expect(problem.message).toContain('goes back from the stage "Out" to "In"');
  expect(problem.linkIndex).toBe(0);
});
