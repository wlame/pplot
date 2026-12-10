import { expect, test } from "bun:test";
import { DEFAULT_CONFIG } from "../../src/core/config";
import { buildLinks, type FramePlacements, type LinkGroup } from "../../src/core/links";
import { buildIndex } from "../../src/core/tree";
import type { CompiledMap, MapLink } from "../../src/core/types";
import { createRenderCaches } from "../../src/viewer/render";
import { type ArrowShape, drawLinks, selfLoop } from "../../src/viewer/render-links";
import { symbolBox } from "../../src/core/geometry";
import { type LinkStyle, readLinkKinds } from "../../src/core/link-kinds";
import { LIGHT_THEME } from "../../src/viewer/theme";
import { n } from "../fixtures";
import { fakeContext } from "./fake-context";

const VP = { width: 1000, height: 600 };

/**
 * Draws arrows between cards at given screen places. Pair `i` joins the nodes `2i` and
 * `2i + 1`; its weight is `weights[i]`. The placements are written by hand, so the test
 * controls exactly where every card is.
 */
function drawPairs(
  rects: Array<[number, number, number, number]>,
  weights: number[],
  options: {
    symbolShape?: (ix: number) => string | null;
    loops?: number[];
    linkStyles?: ReadonlyMap<string, LinkStyle>;
    /** Fields given to every link of the pairs. */
    fields?: Partial<MapLink>;
  } = {},
) {
  const loops = options.loops ?? [];
  const map: CompiledMap = {
    version: 1,
    nodes: rects.map((_, i) => n(`n${i}`)),
    links: [
      ...weights.map((weight, i) => ({
        from: `n${2 * i}`,
        to: `n${2 * i + 1}`,
        weight,
        ...options.fields,
      })),
      ...loops.map((ix) => ({ from: `n${ix}`, to: `n${ix}` })),
    ],
  };
  const index = buildIndex(map);
  const links = buildLinks(index, map);
  const column = (at: number) => Float64Array.from(rects.map((rect) => rect[at]!));
  const placements = {
    left: column(0),
    top: column(1),
    width: column(2),
    height: column(3),
    presence: new Float64Array(rects.length).fill(1),
    ensure: () => {},
    onScreen: () => true,
  } as unknown as FramePlacements;
  const groups = new Map<number, LinkGroup>(
    weights.map((weight, i) => [
      i,
      {
        from: 2 * i,
        to: 2 * i + 1,
        strength: 1,
        weight,
        count: 1,
        firstLink: i,
        kind: -1,
        marked: false,
        step: 0,
      },
    ]),
  );
  loops.forEach((ix, i) => {
    const key = weights.length + i;
    groups.set(key, {
      from: ix,
      to: ix,
      strength: 1,
      weight: 1,
      count: 1,
      firstLink: key,
      kind: -1,
      marked: false,
      step: 0,
    });
  });
  const shapes: ArrowShape[] = [];
  const ctx = fakeContext();
  drawLinks(
    ctx,
    {
      index,
      source: map.links ?? [],
      links,
      groups,
      placements,
      viewport: VP,
      theme: LIGHT_THEME,
      emphasis: null,
      shapes,
      symbolShape: options.symbolShape,
      linkStyles: options.linkStyles,
    },
    createRenderCaches(),
  );
  return { shapes, ctx };
}

test("an arrow to a pseudo-state ends at its symbol, not at the empty place around it", () => {
  const rects: Array<[number, number, number, number]> = [
    [100, 250, 160, 100],
    [500, 250, 160, 100],
  ];
  const plain = drawPairs(rects, [1]).shapes[0]!.points;
  const toDot = drawPairs(rects, [1], { symbolShape: (ix) => (ix === 1 ? "dot" : null) }).shapes[0]!
    .points;
  // To a card, the arrow ends at the card's left border; to a dot, at the dot's left side.
  expect(plain[plain.length - 2]).toBe(500);
  const [dotLeft] = symbolBox("dot", ...rects[1]!);
  expect(toDot[toDot.length - 2]).toBeCloseTo(dotLeft, 6);
  expect(dotLeft).toBeGreaterThan(500);
});

test("the style of a link kind gives the line and the head of its arrows", () => {
  const rects: Array<[number, number, number, number]> = [
    [100, 250, 160, 100],
    [500, 250, 160, 100],
  ];
  // The test's links have no kind; a style for "" applies to them.
  const draw = (style: object) =>
    drawPairs(rects, [1], { linkStyles: readLinkKinds({ "": style }).styles }).ctx.calls;
  const dashes = (calls: ReturnType<typeof draw>) =>
    calls.filter((c) => c.op === "setLineDash").map((c) => (c.args[0] as number[]).length);
  const plain = draw({});
  expect(dashes(plain).every((length) => length === 0)).toBe(true);
  expect(plain.filter((c) => c.op === "fill")).toHaveLength(1); // a filled head
  const dashed = draw({ line: "dashed", head: "open" });
  expect(dashes(dashed).some((length) => length === 2)).toBe(true);
  expect(dashed.filter((c) => c.op === "fill")).toHaveLength(0); // the open head is stroked
  expect(dashed.filter((c) => c.op === "stroke")).toHaveLength(2);
  const headless = draw({ head: "none" });
  expect(headless.filter((c) => c.op === "fill")).toHaveLength(0);
  expect(headless.filter((c) => c.op === "stroke")).toHaveLength(1);
});

test("the ends of a single link carry their labels, beside the line", () => {
  const rects: Array<[number, number, number, number]> = [
    [100, 250, 160, 100],
    [500, 250, 160, 100],
  ];
  const { ctx } = drawPairs(rects, [1], { fields: { fromEnd: "0..*", toEnd: 1 as never } });
  const texts = ctx.calls.filter((c) => c.op === "fillText");
  const at = (text: string) => texts.find((c) => c.args[0] === text)!;
  // "0..*" near the start (the right side of the first card), "1" near the end.
  expect(at("0..*").args[1] as number).toBeGreaterThan(260);
  expect(at("0..*").args[1] as number).toBeLessThan(300);
  expect(at("1").args[1] as number).toBeLessThan(500);
  expect(at("1").args[1] as number).toBeGreaterThan(460);
  // Without the fields there is no such text.
  const plain = drawPairs(rects, [1]).ctx.calls.filter((c) => c.op === "fillText");
  expect(plain.some((c) => c.args[0] === "0..*")).toBe(false);
});

test("a link from a card to itself is a loop around its top-right corner", () => {
  const card: [number, number, number, number] = [400, 250, 160, 100];
  const { shapes } = drawPairs([card, [100, 100, 80, 50]], [], { loops: [0] });
  const points = shapes[0]!.points;
  expect(points).toEqual(selfLoop(...card));
  const right = card[0] + card[2];
  // It leaves through the top border and comes back into the right border.
  expect(points[1]).toBe(card[1]);
  expect(points[points.length - 2]).toBe(right);
  expect(Math.max(...points.filter((_, i) => i % 2 === 0))).toBeGreaterThan(right);
});

test("arrows in the centre of the view win over heavier arrows at its border", () => {
  const rects: Array<[number, number, number, number]> = [];
  const weights: number[] = [];
  // Fifty heavy arrows between small cards along the top border of the view.
  for (let i = 0; i < 50; i++) {
    rects.push([i * 18, 4, 6, 6], [i * 18, 60, 6, 6]);
    weights.push(100);
  }
  // Five light arrows in the middle of the view.
  for (let i = 0; i < 5; i++) {
    rects.push([300 + i * 60, 250, 20, 20], [300 + i * 60, 350, 20, 20]);
    weights.push(1);
  }
  const { shapes } = drawPairs(rects, weights);
  expect(shapes.length).toBe(DEFAULT_CONFIG.arrows.maxQuiet);
  const drawn = new Set(shapes.map((shape) => shape.key));
  for (let key = 50; key < 55; key++) expect(drawn.has(key)).toBe(true);
});
