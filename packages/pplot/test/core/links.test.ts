import { expect, test } from "bun:test";
import fc from "fast-check";
import { applyZoom, fitNode, nodePlacement } from "../../src/core/camera";
import { DEFAULT_DETAIL, walkDetail } from "../../src/core/detail";
import { computeLayout } from "../../src/core/layout/compute";
import {
  buildLinks,
  emphasisFor,
  FramePlacements,
  groupLinks,
  isAncestorOrSelf,
  MIXED_KINDS,
  siblingLinks,
} from "../../src/core/links";
import { buildIndex, ROOT } from "../../src/core/tree";
import type { CompiledMap } from "../../src/core/types";
import { arbMap } from "../arbitraries";
import { deepMap, n, shopMap } from "../fixtures";

const VP = { width: 1000, height: 600 };

/** Two services with three classes each, and links between the classes. */
function twoServices(): CompiledMap {
  return {
    version: 1,
    nodes: [n("s1"), n("s1/a"), n("s1/b"), n("s1/c"), n("s2"), n("s2/x"), n("s2/y"), n("s2/z")],
    links: [
      { from: "s1/a", to: "s2/x" },
      { from: "s1/b", to: "s2/x", weight: 3 },
      { from: "s1/c", to: "s2/y" },
      { from: "s2/z", to: "s1/a" },
      { from: "s1/a", to: "s1/b" },
    ],
  };
}

function setup(map: CompiledMap, zoomInto?: string, factor = 1) {
  const index = buildIndex(map);
  const links = buildLinks(index, map);
  const { layout } = computeLayout(index, siblingLinks(index, links));
  let camera = fitNode(index, layout, ROOT, VP);
  if (zoomInto) {
    const p = nodePlacement(camera, index, layout, index.ixById.get(zoomInto)!);
    camera = applyZoom(
      camera,
      index,
      layout,
      VP,
      p.left + p.width / 2,
      p.top + p.height / 2,
      factor,
    );
  }
  const placements = new FramePlacements(index, layout);
  placements.begin(camera, VP, DEFAULT_DETAIL);
  const groups = groupLinks(index, links, placements);
  const named = [...groups.values()].map((g) => ({
    from: index.nodes[g.from]!.id,
    to: index.nodes[g.to]!.id,
    count: g.count,
    weight: g.weight,
    strength: g.strength,
  }));
  return { index, links, layout, camera, placements, groups, named };
}

test("links to an ancestor or a descendant are not drawable; a link to itself is a loop", () => {
  const map = shopMap();
  map.links = [
    { from: "a/b/d", to: "a/c" },
    { from: "a", to: "a/b/d" },
    { from: "e", to: "e" },
    { from: "a/c", to: "gone" },
  ];
  const index = buildIndex(map);
  const table = buildLinks(index, map);
  expect(table.count).toBe(2);
  expect(Array.from(table.original)).toEqual([0, 2]);
  expect(isAncestorOrSelf(index, index.ixById.get("a")!, index.ixById.get("a/b/d")!)).toBe(true);
  expect(isAncestorOrSelf(index, index.ixById.get("a/c")!, index.ixById.get("a/b/d")!)).toBe(false);
  expect(isAncestorOrSelf(index, ROOT, 0)).toBe(true);
});

test("with both services closed, their links merge into one arrow per direction", () => {
  // Zoomed out, each service is a closed card.
  const { named } = setup(twoServices(), "s1", 0.55);
  expect(named).toEqual([
    { from: "s1", to: "s2", count: 3, weight: 5, strength: 1 },
    { from: "s2", to: "s1", count: 1, weight: 1, strength: 1 },
  ]);
});

test("links that the arrow mode leaves out take no part in a merged arrow", () => {
  const { index, links, placements } = setup(twoServices(), "s1", 0.55);
  // Only the first two links: s1/a to s2/x, and s1/b to s2/x (weight 3).
  const drawn = Uint8Array.from([1, 1, 0, 0, 0]);
  const groups = groupLinks(index, links, placements, new Map(), { drawn });
  expect([...groups.values()].map((g) => [index.nodes[g.from]!.id, g.count, g.weight])).toEqual([
    ["s1", 2, 4],
  ]);
});

test("the cards of a frame are the closed nodes in view; an open container gives its children", () => {
  const ids = (s: ReturnType<typeof setup>) =>
    [...s.placements.cardsInView()].map((ix) => s.index.nodes[ix]!.id).sort();
  // Zoomed out, both services are closed cards.
  expect(ids(setup(twoServices(), "s1", 0.55))).toEqual(["s1", "s2"]);
  // With s1 open, its classes are the cards, and s1 itself is a frame below the arrows.
  const map = twoServices();
  map.nodes[4]!.weight = 0.3;
  expect(ids(setup(map))).toEqual(["s1/a", "s1/b", "s1/c", "s2"]);
});

test("with one service open, its side shows the classes and the other side stays merged", () => {
  const far = setup(twoServices(), "s1", 0.55);
  const p = nodePlacement(far.camera, far.index, far.layout, far.index.ixById.get("s1")!);
  // Bring s1 to the left part of the view and enlarge it until it is open while s2 is not.
  const map = twoServices();
  map.nodes[4]!.weight = 0.3; // s2 is much smaller than s1
  const { named } = setup(map);
  expect(p.width).toBeGreaterThan(0);
  const pairs = named.map((g) => `${g.from}>${g.to}:${g.count}`).sort();
  expect(pairs).toEqual(["s1/a>s1/b:1", "s1/a>s2:1", "s1/b>s2:1", "s1/c>s2:1", "s2>s1/a:1"]);
});

test("with both services open, every link is its own arrow", () => {
  const map = twoServices();
  const { index, links, layout } = setup(map);
  // Settings under which both services are fully open in the fitted view.
  const eager = { openStart: 0.1, openEnd: 0.2, minOpenPx: 50, maxOpenPx: 640 };
  const placements = new FramePlacements(index, layout);
  placements.begin(fitNode(index, layout, ROOT, VP), VP, eager);
  const groups = groupLinks(index, links, placements);
  expect(groups.size).toBe(5);
  expect([...groups.values()].every((g) => g.count === 1 && g.strength === 1)).toBe(true);
});

test("while a container opens, the merged and the fine arrows share the strength", () => {
  const map = twoServices();
  const { index, links, layout } = setup(map);
  const placements = new FramePlacements(index, layout);
  let sawBlend = false;
  for (let width = 600; width <= 2400; width += 25) {
    const view = { width, height: width * 0.6 };
    placements.begin(fitNode(index, layout, ROOT, view), view, DEFAULT_DETAIL);
    const groups = groupLinks(index, links, placements);
    const s1 = index.ixById.get("s1")!;
    const presence = placements.presence[s1]!;
    if (presence > 0.05 && presence < 0.95) {
      sawBlend = true;
      // The arrow between the two closed cards and the arrows between classes exist together,
      // and the presences of one side always add up to 1.
      placements.ensure(index.ixById.get("s1/a")!);
      expect(placements.presence[index.ixById.get("s1/a")!]! + presence).toBeCloseTo(1, 9);
      expect(groups.size).toBeGreaterThan(2);
    }
    for (const g of groups.values()) {
      expect(g.strength).toBeGreaterThan(0);
      expect(g.strength).toBeLessThanOrEqual(1);
    }
  }
  expect(sawBlend).toBe(true);
});

test("the strengths of all arrows of one link always add up to 1 while both ends are in view", () => {
  const map = twoServices();
  map.links = [{ from: "s1/a", to: "s2/x" }];
  const { index, links, layout } = setup(map);
  const placements = new FramePlacements(index, layout);
  for (let width = 500; width <= 2600; width += 37) {
    const view = { width, height: width * 0.6 };
    placements.begin(fitNode(index, layout, ROOT, view), view, DEFAULT_DETAIL);
    let total = 0;
    for (const g of groupLinks(index, links, placements).values()) total += g.strength;
    // Arrows fainter than the visibility threshold are left out, so the sum may be a little below 1.
    expect(total).toBeGreaterThan(0.95);
    expect(total).toBeLessThanOrEqual(1 + 1e-9);
  }
});

test("the placements agree with the drawing walk", () => {
  fc.assert(
    fc.property(arbMap(40), (map) => {
      const index = buildIndex(map);
      const { layout } = computeLayout(index);
      const camera = fitNode(index, layout, ROOT, VP);
      const placements = new FramePlacements(index, layout);
      placements.begin(camera, VP, DEFAULT_DETAIL);
      walkDetail(index, layout, camera, VP, DEFAULT_DETAIL, (ix, l, t, w, h) => {
        placements.ensure(ix);
        expect(placements.left[ix]).toBeCloseTo(l, 6);
        expect(placements.top[ix]).toBeCloseTo(t, 6);
        expect(placements.width[ix]).toBeCloseTo(w, 6);
        expect(placements.height[ix]).toBeCloseTo(h, 6);
      });
    }),
  );
});

test("placements work twelve levels deep and for nodes outside the anchor", () => {
  const map = deepMap();
  const index = buildIndex(map);
  const { layout } = computeLayout(index);
  const leaf = index.nodes.length - 1;
  const camera = fitNode(index, layout, leaf, VP);
  const placements = new FramePlacements(index, layout);
  placements.begin(camera, VP, DEFAULT_DETAIL);
  placements.ensure(leaf);
  const expected = nodePlacement(camera, index, layout, leaf);
  expect(placements.left[leaf]).toBeCloseTo(expected.left, 4);
  expect(placements.width[leaf]).toBeCloseTo(expected.width, 4);
  const topLevelLeaf = index.ixById.get("s")!;
  placements.ensure(topLevelLeaf);
  expect(placements.onScreen(topLevelLeaf)).toBe(false);
  expect(Number.isFinite(placements.left[topLevelLeaf]!)).toBe(true);
});

test("arrows between two stand-ins that are both off screen are left out", () => {
  const { index, links, layout, camera } = setup(twoServices());
  const s2x = nodePlacement(camera, index, layout, index.ixById.get("s2/x")!);
  // Look at one class of s2 only: the link inside s1 has both ends off screen.
  const near = fitNode(index, layout, index.ixById.get("s2/x")!, VP);
  const placements = new FramePlacements(index, layout);
  placements.begin(near, VP, DEFAULT_DETAIL);
  const ids = [...groupLinks(index, links, placements).values()].map(
    (g) => `${index.nodes[g.from]!.id}>${index.nodes[g.to]!.id}`,
  );
  expect(s2x.width).toBeGreaterThan(0);
  expect(ids).not.toContain("s1/a>s1/b");
  expect(ids.some((id) => id.endsWith(">s2/x"))).toBe(true);
});

test("sibling links are merged per pair of children of the common container", () => {
  const map = twoServices();
  const index = buildIndex(map);
  const table = buildLinks(index, map);
  const siblings = siblingLinks(index, table);
  const s1 = index.ixById.get("s1")!;
  const s2 = index.ixById.get("s2")!;
  const top = siblings.get(ROOT)!.map(([a, b, w]) => [a, b, w]);
  expect(top).toEqual([
    [s1, s2, 5],
    [s2, s1, 1],
  ]);
  expect(siblings.get(s1)).toEqual([[index.ixById.get("s1/a")!, index.ixById.get("s1/b")!, 1]]);
  expect(siblings.has(s2)).toBe(false);
});

test("a loop is grouped only while its node is what the reader sees", () => {
  const map = twoServices();
  map.links = [{ from: "s1/a", to: "s1/a" }];
  const { index, links, layout } = setup(map);
  const a = index.ixById.get("s1/a")!;
  // Both services open: the loop is an arrow from s1/a to itself.
  const open = new FramePlacements(index, layout);
  open.begin(fitNode(index, layout, ROOT, VP), VP, {
    openStart: 0.1,
    openEnd: 0.2,
    minOpenPx: 50,
    maxOpenPx: 640,
  });
  expect([...groupLinks(index, links, open).values()].map((g) => [g.from, g.to])).toEqual([[a, a]]);
  // Closed services: the loop is inside s1 and is not drawn, not even on s1. These
  // settings open a container only when it is far larger than the view.
  const closed = new FramePlacements(index, layout);
  closed.begin(fitNode(index, layout, ROOT, VP), VP, {
    openStart: 0.95,
    openEnd: 0.99,
    minOpenPx: 5000,
    maxOpenPx: 6000,
  });
  expect(groupLinks(index, links, closed).size).toBe(0);
});

test("merged weights equal the sum of the links that are drawn", () => {
  fc.assert(
    fc.property(
      arbMap(30),
      fc.array(fc.tuple(fc.nat(29), fc.nat(29), fc.integer({ min: 1, max: 5 })), { maxLength: 40 }),
      (map, picks) => {
        const count = map.nodes.length;
        map.links = picks.map(([a, b, weight]) => ({
          from: map.nodes[a % count]!.id,
          to: map.nodes[b % count]!.id,
          weight,
        }));
        const index = buildIndex(map);
        const table = buildLinks(index, map);
        const siblings = siblingLinks(index, table);
        let merged = 0;
        for (const list of siblings.values()) for (const [, , weight] of list) merged += weight;
        let drawable = 0;
        for (let i = 0; i < table.count; i++) {
          // A loop joins a node with itself: it belongs to no pair of siblings.
          if (table.from[i] !== table.to[i]) drawable += table.weight[i]!;
        }
        // Every other drawable link belongs to exactly one pair of siblings somewhere in the tree.
        expect(merged).toBe(drawable);
      },
    ),
  );
});

test("emphasis lights the focus, its arrows and the nodes at their other ends", () => {
  const { index, groups } = setup(twoServices(), "s1", 0.55);
  const s1 = index.ixById.get("s1")!;
  const s2 = index.ixById.get("s2")!;
  const emphasis = emphasisFor(index, groups, s1);
  expect([...emphasis.whole].sort()).toEqual([s1, s2].sort());
  expect(emphasis.groups.size).toBe(2);
  // A focus that is hidden inside a closed container still lights that container's arrows.
  const hidden = emphasisFor(index, groups, index.ixById.get("s2/z")!);
  expect(hidden.groups.size).toBe(2);
  expect(hidden.path.has(s2)).toBe(true);
});

test("an arrow knows the kind its links share, or that they differ", () => {
  const map = twoServices();
  map.links = [
    { from: "s1/a", to: "s2/x", kind: "calls" },
    { from: "s1/b", to: "s2/x", kind: "calls" },
    { from: "s2/z", to: "s1/a", kind: "calls" },
    { from: "s2/y", to: "s1/a", kind: "reads" },
    { from: "s1/c", to: "s2/y" },
  ];
  const index = buildIndex(map);
  const table = buildLinks(index, map);
  expect(table.kindNames).toEqual(["calls", "reads"]);
  expect(Array.from(table.kind)).toEqual([0, 0, 0, 1, -1]);
  const { groups } = setup(map, "s1", 0.55);
  const byPair = new Map(
    [...groups.values()].map((g) => [
      `${index.nodes[g.from]!.id}>${index.nodes[g.to]!.id}`,
      g.kind,
    ]),
  );
  expect(byPair.get("s2>s1")).toBe(MIXED_KINDS); // calls and reads
  expect(byPair.get("s1>s2")).toBe(MIXED_KINDS); // calls, calls and a link without a kind
  const same = twoServices();
  same.links = [
    { from: "s1/a", to: "s2/x", kind: "calls" },
    { from: "s1/b", to: "s2/y", kind: "calls" },
  ];
  const only = [...setup(same, "s1", 0.55).groups.values()];
  expect(only).toHaveLength(1);
  expect(only[0]!.kind).toBe(0);
});
