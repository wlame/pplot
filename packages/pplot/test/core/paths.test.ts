import { expect, test } from "bun:test";
import { buildLinks } from "../../src/core/links";
import { lanePaths, pathsContainerOf, pathsThrough } from "../../src/core/paths";
import { buildIndex } from "../../src/core/tree";
import type { CompiledMap } from "../../src/core/types";
import { n } from "../fixtures";

/**
 * A diagnosis in three lanes: two symptoms, three signals, two places to look. One signal
 * is a container, and one link goes backwards.
 */
function triage(): CompiledMap {
  return {
    version: 1,
    nodes: [
      n("t", { layout: { lanes: ["Symptom", "Signal", "Look at"] } }),
      n("t/slow", { lane: "Symptom" }),
      n("t/crash", { lane: "Symptom" }),
      n("t/queue", { lane: "Signal" }),
      n("t/memory", { lane: "Signal" }),
      n("t/memory/heap"),
      n("t/disk", { lane: "Signal" }),
      n("t/workers", { lane: "Look at" }),
      n("t/limits", { lane: "Look at" }),
      n("outside"),
    ],
    links: [
      { from: "t/slow", to: "t/queue" },
      { from: "t/slow", to: "t/memory/heap" },
      { from: "t/crash", to: "t/memory" },
      { from: "t/queue", to: "t/workers" },
      { from: "t/limits", to: "t/memory" }, // written backwards: still one line, read forwards
      { from: "t/memory/heap", to: "t/limits" },
      { from: "t/queue", to: "t/disk" }, // inside one lane
      { from: "t/slow", to: "outside" }, // leaves the container
    ],
  };
}

function setup() {
  const map = triage();
  const index = buildIndex(map);
  const links = buildLinks(index, map);
  const model = lanePaths(index, links, index.ixById.get("t")!)!;
  const id = (item: number) => index.nodes[model.items[item]!.node]!.id.slice(2);
  const item = (name: string) => model.items.findIndex((_, i) => id(i) === name);
  return { index, links, model, id, item };
}

test("the lanes are the columns, and each child is an item with its row", () => {
  const { model, id } = setup();
  expect(model.columns).toEqual(["Symptom", "Signal", "Look at"]);
  expect(model.items.map((item, i) => [id(i), item.column, item.row])).toEqual([
    ["slow", 0, 0],
    ["crash", 0, 1],
    ["queue", 1, 0],
    ["memory", 1, 1],
    ["disk", 1, 2],
    ["workers", 2, 0],
    ["limits", 2, 1],
  ]);
});

test("links become lines between items of different lanes, merged and read forwards", () => {
  const { model, id } = setup();
  expect(model.edges.map((edge) => [id(edge.from), id(edge.to), edge.links.length])).toEqual([
    ["slow", "queue", 1],
    // The link into the container "memory" counts for it.
    ["slow", "memory", 1],
    ["crash", "memory", 1],
    ["queue", "workers", 1],
    // Two links, one of them written from the later lane to the earlier one.
    ["memory", "limits", 2],
  ]);
  expect(model.withinLane).toBe(1);
});

test("the paths through an item are what it leads to and what leads to it, not its siblings", () => {
  const { model, id, item } = setup();
  const names = (flags: Uint8Array) => [...flags].flatMap((on, i) => (on ? [id(i)] : []));
  const edgesOf = (flags: Uint8Array) =>
    model.edges.flatMap((edge, i) => (flags[i] ? [`${id(edge.from)}>${id(edge.to)}`] : []));

  // From a symptom: everything downstream of it.
  const slow = pathsThrough(model, item("slow"));
  expect(names(slow.items)).toEqual(["slow", "queue", "memory", "workers", "limits"]);
  expect(edgesOf(slow.edges)).toEqual([
    "slow>queue",
    "slow>memory",
    "queue>workers",
    "memory>limits",
  ]);

  // From the middle: both ways, but not the other signal of the same symptom.
  const memory = pathsThrough(model, item("memory"));
  expect(names(memory.items)).toEqual(["slow", "crash", "memory", "limits"]);
  expect(edgesOf(memory.edges)).toEqual(["slow>memory", "crash>memory", "memory>limits"]);

  // From the end: everything upstream.
  expect(names(pathsThrough(model, item("workers")).items)).toEqual(["slow", "queue", "workers"]);
  // An item without lines is alone on its paths; an unknown item gives nothing.
  expect(names(pathsThrough(model, item("disk")).items)).toEqual(["disk"]);
  expect(names(pathsThrough(model, 99).items)).toEqual([]);
});

test("a container without lanes, or with one lane only, has no paths picture", () => {
  const map = triage();
  const index = buildIndex(map);
  const links = buildLinks(index, map);
  expect(lanePaths(index, links, index.ixById.get("t/memory")!)).toBeNull();
  const one: CompiledMap = {
    version: 1,
    nodes: [n("p"), n("p/a", { lane: "Only" }), n("p/b", { lane: "Only" })],
  };
  const oneIndex = buildIndex(one);
  expect(lanePaths(oneIndex, buildLinks(oneIndex, one), 0)).toBeNull();
});

test("the container of the picture is the node itself or the nearest one around it with lanes", () => {
  const { index } = setup();
  const ix = (id: string) => index.ixById.get(id)!;
  expect(pathsContainerOf(index, ix("t"))).toBe(ix("t"));
  expect(pathsContainerOf(index, ix("t/memory/heap"))).toBe(ix("t"));
  expect(pathsContainerOf(index, ix("outside"))).toBeNull();
});
