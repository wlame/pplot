import { expect, test } from "bun:test";
import { DEFAULT_CONFIG } from "../../src/core/config";
import { buildLinks, type FramePlacements, type LinkGroup } from "../../src/core/links";
import { buildIndex } from "../../src/core/tree";
import type { CompiledMap } from "../../src/core/types";
import { createRenderCaches } from "../../src/viewer/render";
import { type ArrowShape, drawLinks } from "../../src/viewer/render-links";
import { LIGHT_THEME } from "../../src/viewer/theme";
import { n } from "../fixtures";
import { fakeContext } from "./fake-context";

const VP = { width: 1000, height: 600 };

/**
 * Draws arrows between cards at given screen places. Pair `i` joins the nodes `2i` and
 * `2i + 1`; its weight is `weights[i]`. The placements are written by hand, so the test
 * controls exactly where every card is.
 */
function drawPairs(rects: Array<[number, number, number, number]>, weights: number[]) {
  const map: CompiledMap = {
    version: 1,
    nodes: rects.map((_, i) => n(`n${i}`)),
    links: weights.map((weight, i) => ({ from: `n${2 * i}`, to: `n${2 * i + 1}`, weight })),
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
    },
    createRenderCaches(),
  );
  return { shapes, ctx };
}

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
