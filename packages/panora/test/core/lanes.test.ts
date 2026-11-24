import { expect, test } from "bun:test";
import { computeLayout } from "../../src/core/layout/compute";
import {
  LANE_TITLE_SHARE,
  laneBands,
  laneOrder,
  lanesLayout,
  lanesOf,
} from "../../src/core/layout/lanes";
import type { LayoutChild } from "../../src/core/layout/strategy";
import { buildLinks, siblingLinks } from "../../src/core/links";
import { buildIndex } from "../../src/core/tree";
import type { CompiledMap, LayoutHints } from "../../src/core/types";
import { n } from "../fixtures";

const RATIO = 1.6;
/** Runs the strategy for children given by their lanes. Every card has weight 1. */
function arrange(lanes: Array<string | undefined>, hints: LayoutHints = {}, targetRatio = 1.6) {
  const children: LayoutChild[] = lanes.map((lane) => ({ weight: 1, ratio: RATIO, lane }));
  const raw = lanesLayout({ targetRatio, children, links: [], hints });
  const rect = (i: number) => ({
    x: raw[i * 4]!,
    y: raw[i * 4 + 1]!,
    w: raw[i * 4 + 2]!,
    h: raw[i * 4 + 3]!,
  });
  return { cards: lanes.map((_, i) => rect(i)), room: rect(lanes.length), raw };
}

test("lanes are ordered by the list first, then by first use; unlaned children come last", () => {
  expect(laneOrder(["c", "a", "unused", 7], ["a", "", "b", "c", "a"])).toEqual(["c", "a", "b", ""]);
  expect(laneOrder(undefined, ["x", "y", "x"])).toEqual(["x", "y"]);
  expect(laneOrder(["", "a"], ["a", ""])).toEqual(["", "a"]);
});

test("with the direction right, lanes are columns and cards keep their order inside a lane", () => {
  const { cards } = arrange(["in", "work", "in", "out"]);
  // "in" holds the first and the third card: same column, one below the other.
  expect(cards[2]!.x).toBe(cards[0]!.x);
  expect(cards[2]!.y).toBeGreaterThan(cards[0]!.y + cards[0]!.h);
  // The lanes follow each other from the left to the right, with room between them.
  expect(cards[1]!.x).toBeGreaterThan(cards[0]!.x + cards[0]!.w);
  expect(cards[3]!.x).toBeGreaterThan(cards[1]!.x + cards[1]!.w);
  // All lanes start at the same height, below the title strip.
  expect(cards[1]!.y).toBe(cards[0]!.y);
  expect(cards[0]!.y).toBeCloseTo(LANE_TITLE_SHARE, 10);
});

test("with the direction down, lanes are rows, each with its own title strip", () => {
  const { cards } = arrange(["in", "work", "in"], { direction: "down" });
  expect(cards[2]!.y).toBe(cards[0]!.y);
  expect(cards[2]!.x).toBeGreaterThan(cards[0]!.x + cards[0]!.w);
  // The second lane lies below the first, with room for its own title.
  expect(cards[1]!.y).toBeGreaterThan(cards[0]!.y + cards[0]!.h + LANE_TITLE_SHARE);
});

test("the listed order of lanes wins over the order of use", () => {
  const { cards } = arrange(["b", "a"], { lanes: ["a", "b"] });
  expect(cards[1]!.x).toBeLessThan(cards[0]!.x);
});

test("a long lane continues on a second line when that fits the space better", () => {
  const lanes = Array.from({ length: 12 }, () => "one");
  const tall = arrange(lanes, {}, 0.1); // a narrow space: one line
  expect(new Set(tall.cards.map((card) => card.x)).size).toBe(1);
  const wide = arrange(lanes, {}, 4); // a wide space: several lines side by side
  expect(new Set(wide.cards.map((card) => card.x)).size).toBeGreaterThan(1);
  // No two cards overlap.
  for (let i = 0; i < 12; i++) {
    for (let j = i + 1; j < 12; j++) {
      const [a, b] = [wide.cards[i]!, wide.cards[j]!];
      const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
      expect(apart).toBe(true);
    }
  }
});

test("the strategy asks for the room of the title strips and the band edges", () => {
  const { cards, room, raw } = arrange(["a", "b"]);
  expect(raw.length).toBe(3 * 4);
  expect(room.y).toBe(0); // the strip above the cards
  expect(room.x).toBeLessThan(cards[0]!.x);
  expect(room.x + room.w).toBeGreaterThan(cards[1]!.x + cards[1]!.w);
  expect(room.y + room.h).toBeGreaterThan(cards[0]!.y + cards[0]!.h);
  expect(lanesLayout({ targetRatio: 1, children: [], links: [], hints: {} }).length).toBe(0);
});

test("the bands lie around the cards of each lane and meet half-way between two lanes", () => {
  const { cards, room } = arrange(["a", "b", "a"]);
  const bands = laneBands(cards, [0, 1, 0], ["a", "b"], true);
  expect(bands.map((band) => band.name)).toEqual(["a", "b"]);
  const [a, b] = bands as [(typeof bands)[number], (typeof bands)[number]];
  expect(a.x + a.w).toBeCloseTo(b.x, 10); // they share a border
  expect(a.x + a.w).toBeCloseTo((cards[0]!.x + cards[0]!.w + cards[1]!.x) / 2, 10);
  expect(a.y).toBeCloseTo(0, 10);
  expect(a.titleHeight).toBeCloseTo(LANE_TITLE_SHARE, 10);
  expect(a.h).toBe(b.h); // both bands are as high as the tallest lane
  // The bands stay inside the room that the strategy asked for.
  expect(a.x).toBeGreaterThanOrEqual(room.x - 1e-9);
  expect(b.x + b.w).toBeLessThanOrEqual(room.x + room.w + 1e-9);
  expect(a.y + a.h).toBeLessThanOrEqual(room.y + room.h + 1e-9);
});

test("bands of rows are stacked, and one lane alone still has room around it", () => {
  const down = arrange(["a", "b"], { direction: "down" });
  const rows = laneBands(down.cards, [0, 1], ["a", "b"], false);
  expect(rows[0]!.y + rows[0]!.h).toBeCloseTo(rows[1]!.y, 10);
  expect(rows[0]!.w).toBe(rows[1]!.w);
  expect(rows[1]!.y + rows[1]!.h).toBeLessThanOrEqual(down.room.y + down.room.h + 1e-9);
  const alone = arrange(["a"]);
  const [band] = laneBands(alone.cards, [0], ["a"], true);
  expect(band!.x).toBeLessThan(alone.cards[0]!.x);
  expect(band!.x).toBeGreaterThanOrEqual(alone.room.x - 1e-9);
  expect(laneBands([], [], [], true)).toEqual([]);
});

/** A container with three stages, written with lanes. */
function pipeline(layout?: LayoutHints): CompiledMap {
  return {
    version: 1,
    nodes: [
      n("p", { layout }),
      n("p/read", { lane: "ingest" }),
      n("p/clean", { lane: "transform" }),
      n("p/join", { lane: " transform " }),
      n("p/report", { lane: "serve" }),
      n("p/misc"),
    ],
    links: [{ from: "p/read", to: "p/clean" }],
  };
}

test("a container whose children have lanes uses the lanes layout by itself", () => {
  const map = pipeline();
  const index = buildIndex(map);
  expect(lanesOf(index, 0)).toEqual({
    names: ["ingest", "transform", "serve", ""],
    laneOfChild: [0, 1, 1, 2, 3],
    columns: true,
  });
  const { layout, problems } = computeLayout(index, siblingLinks(index, buildLinks(index, map)));
  expect(problems).toEqual([]);
  const x = (id: string) => layout.rects[index.ixById.get(id)! * 4]!;
  const y = (id: string) => layout.rects[index.ixById.get(id)! * 4 + 1]!;
  // The two cards of "transform" share a column although only one of them is linked.
  expect(x("p/join")).toBeCloseTo(x("p/clean"), 10);
  expect(x("p/clean")).toBeGreaterThan(x("p/read"));
  expect(x("p/report")).toBeGreaterThan(x("p/clean"));
  expect(y("p/join")).toBeGreaterThan(y("p/clean"));
  // Everything, the title strip included, lies inside the container.
  for (let ix = 1; ix < 6; ix++) {
    const [left, top, width, height] = layout.rects.slice(ix * 4, ix * 4 + 4);
    expect(left!).toBeGreaterThan(0);
    expect(top!).toBeGreaterThan(0);
    expect(left! + width!).toBeLessThan(1);
    expect(top! + height!).toBeLessThan(1);
  }
});

test("a layout hint decides: another strategy switches lanes off, and lanes can be forced", () => {
  expect(lanesOf(buildIndex(pipeline({ strategy: "grid" })), 0)).toBeNull();
  expect(lanesOf(buildIndex(pipeline({ direction: "down" })), 0)!.columns).toBe(false);
  const plain: CompiledMap = { version: 1, nodes: [n("p"), n("p/a"), n("p/b")] };
  expect(lanesOf(buildIndex(plain), 0)).toBeNull();
  plain.nodes[0] = n("p", { layout: { strategy: "lanes" } });
  expect(lanesOf(buildIndex(plain), 0)!.names).toEqual([""]);
  expect(lanesOf(buildIndex(plain), 1)).toBeNull(); // no children
  expect(lanesOf(buildIndex(plain), -1)).toBeNull(); // the top of the map has no lanes
});
