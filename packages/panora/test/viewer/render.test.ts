import { expect, test } from "bun:test";
import { applyZoom, fitNode } from "../../src/core/camera";
import { resolveKinds } from "../../src/core/kinds";
import { computeLayout } from "../../src/core/layout/compute";
import { buildIndex, ROOT } from "../../src/core/tree";
import type { CompiledMap } from "../../src/core/types";
import { DEFAULT_DETAIL } from "../../src/core/detail";
import { createRenderCaches, drawFrame, type Frame } from "../../src/viewer/render";
import { DARK_THEME, LIGHT_THEME } from "../../src/viewer/theme";
import { shopMap } from "../fixtures";
import { type FakeContext, fakeContext } from "./fake-context";

const VP = { width: 1000, height: 600 };

function frameFor(map: CompiledMap, zoom = 1, theme = LIGHT_THEME): Frame {
  const index = buildIndex(map);
  const { layout } = computeLayout(index);
  let camera = fitNode(index, layout, ROOT, VP);
  if (zoom !== 1) camera = applyZoom(camera, index, layout, VP, 500, 300, zoom);
  return {
    index,
    layout,
    kinds: resolveKinds(map.kinds).kinds,
    camera,
    viewport: VP,
    dpr: 2,
    theme,
    detail: DEFAULT_DETAIL,
    selected: null,
    hovered: null,
    emphasis: null,
  };
}

const texts = (ctx: FakeContext) =>
  ctx.calls.filter((c) => c.op === "fillText").map((c) => c.args[0]);
const fills = (ctx: FakeContext) =>
  ctx.calls.filter((c) => c.op === "set fillStyle").map((c) => c.args[0]);

test("the frame starts with the device-pixel transform and the background", () => {
  const ctx = fakeContext();
  drawFrame(ctx, frameFor(shopMap()), createRenderCaches());
  expect(ctx.calls[0]).toEqual({ op: "setTransform", args: [2, 0, 0, 2, 0, 0] });
  expect(fills(ctx)[0]).toBe(LIGHT_THEME.background);
  expect(ctx.calls.some((c) => c.op === "fillRect" && c.args.join() === "0,0,1000,600")).toBe(true);
});

test("every visible node is drawn once", () => {
  const ctx = fakeContext();
  expect(drawFrame(ctx, frameFor(shopMap()), createRenderCaches()).drawn).toBe(4); // "d" is inside the closed container "b"
});

test("large cards show their labels and small cards show none", () => {
  const near = fakeContext();
  drawFrame(near, frameFor(shopMap()), createRenderCaches());
  // "b" is a closed container: besides its title it shows a count and a preview of its content.
  expect(texts(near)).toEqual(["a", "b", "1 item", "d", "c", "e"]);
  const far = fakeContext();
  drawFrame(far, frameFor(shopMap(), 0.45), createRenderCaches());
  // Zoomed out, "a" is closed: it shows a count and a preview of its two inner items.
  expect(texts(far)).toEqual(["a", "2 items", "b", "1", "c", "e"]);
});

test("a label from map data is drawn as text and long labels are truncated", () => {
  const map = shopMap();
  map.nodes[4]!.label = `<img src=x onerror=alert(1)> ${"long ".repeat(200)}`;
  const ctx = fakeContext();
  drawFrame(ctx, frameFor(map), createRenderCaches());
  const label = texts(ctx).find((t) => String(t).startsWith("<img")) as string;
  expect(label.endsWith("…")).toBe(true);
  expect(label.length).toBeLessThan(200);
});

test("an area uses the tint fill and a service uses the card fill", () => {
  const map = shopMap();
  map.nodes[0]!.kind = "area";
  map.nodes[4]!.kind = "service";
  const ctx = fakeContext();
  drawFrame(ctx, frameFor(map), createRenderCaches());
  expect(fills(ctx)).toContain(LIGHT_THEME.tints.gray);
  expect(fills(ctx)).toContain(LIGHT_THEME.cardFill);
  expect(fills(ctx)).toContain(LIGHT_THEME.tones.teal);
});

test("the dark theme changes the colours", () => {
  const ctx = fakeContext();
  drawFrame(ctx, frameFor(shopMap(), 1, DARK_THEME), createRenderCaches());
  expect(fills(ctx)[0]).toBe(DARK_THEME.background);
  expect(fills(ctx)).not.toContain(LIGHT_THEME.cardFill);
});

test("every mark shape can be drawn", () => {
  const map = shopMap();
  const kinds = ["service", "database", "function", "class", "table"];
  map.nodes.forEach((node, i) => {
    node.kind = kinds[i];
  });
  const ctx = fakeContext();
  expect(() => drawFrame(ctx, frameFor(map), createRenderCaches())).not.toThrow();
  expect(ctx.calls.some((c) => c.op === "arc")).toBe(true);
  expect(ctx.calls.some((c) => c.op === "lineTo")).toBe(true);
});

test("text measurements are cached between frames", () => {
  const ctx = fakeContext();
  const cache = createRenderCaches();
  drawFrame(ctx, frameFor(shopMap()), cache);
  const first = ctx.calls.filter((c) => c.op === "measureText").length;
  expect(first).toBeGreaterThan(0);
  drawFrame(ctx, frameFor(shopMap()), cache);
  expect(ctx.calls.filter((c) => c.op === "measureText").length).toBe(first);
});

test("an arrow is found near its curve and not far from it", () => {
  const { arrowAt, ARROW_HIT_PX } =
    require("../../src/viewer/render-links") as typeof import("../../src/viewer/render-links");
  const shapes = [
    { key: 7, x0: 0, y0: 0, cx: 50, cy: 20, x1: 100, y1: 0 },
    { key: 9, x0: 0, y0: 100, cx: 50, cy: 100, x1: 100, y1: 100 },
  ];
  expect(arrowAt(shapes, 50, 15)).toBe(7); // the curve's middle is at y = 15
  expect(arrowAt(shapes, 50, 15 + ARROW_HIT_PX - 1)).toBe(7);
  expect(arrowAt(shapes, 50, 60)).toBeNull();
  expect(arrowAt(shapes, 50, 98)).toBe(9);
  expect(arrowAt(shapes, -3, 0)).toBe(7); // just before the start
  expect(arrowAt([], 0, 0)).toBeNull();
});

test("a card with data shows badge, subtitle, footer counters, bar and summary", () => {
  const map = shopMap();
  map.nodes[4] = {
    id: "e",
    kind: "service",
    subtitle: "Go · gRPC",
    badge: "v2",
    badgeTone: "teal",
    summary: "Takes payments.",
    bar: [
      { value: 3, tone: "teal" },
      { value: 1, tone: "coral" },
    ],
    stats: [
      { label: "endpoints", value: 12 },
      { label: "owner", value: "team-a" },
    ],
  };
  const ctx = fakeContext();
  drawFrame(ctx, frameFor(map), createRenderCaches());
  const drawnTexts = texts(ctx);
  expect(drawnTexts).toContain("e");
  expect(drawnTexts).toContain("v2");
  expect(drawnTexts).toContain("Go · gRPC");
  expect(drawnTexts).toContain("Takes payments.");
  expect(drawnTexts).toContain("endpoints 12  ·  owner team-a");
  // The bar: one rectangle per part, three times as wide for the part with value 3.
  const bars = ctx.calls.filter((c) => c.op === "fillRect").slice(1); // the first is the background
  expect(bars).toHaveLength(2);
  expect((bars[0]!.args[2] as number) / (bars[1]!.args[2] as number)).toBeGreaterThan(2.5);
  expect(fills(ctx)).toContain(LIGHT_THEME.tones.coral);
});

test("text grows with the card", () => {
  const sizeOf = (zoom: number) => {
    const ctx = fakeContext();
    // Two cards side by side: zooming out makes them narrower than the size where text stops growing.
    drawFrame(
      ctx,
      frameFor({ version: 1, nodes: [{ id: "one" }, { id: "two" }] }, zoom),
      createRenderCaches(),
    );
    const font = ctx.calls.filter((c) => c.op === "set font").map((c) => String(c.args[0]))[0]!;
    return Number(/ ([\d.]+)px /.exec(font)![1]);
  };
  expect(sizeOf(1)).toBeGreaterThan(sizeOf(0.45));
  expect(sizeOf(1)).toBeLessThanOrEqual(24);
});

test("a long preview list ends with a count of the rest", () => {
  const nodes = [
    { id: "p" },
    ...Array.from({ length: 30 }, (_, i) => ({ id: `p/c${i}`, parentId: "p" })),
    { id: "q" },
  ];
  const ctx = fakeContext();
  drawFrame(ctx, frameFor({ version: 1, nodes }, 0.45), createRenderCaches());
  const drawnTexts = texts(ctx).map(String);
  expect(drawnTexts).toContain("30 items");
  expect(drawnTexts).toContain("c0");
  const more = drawnTexts.find((t) => t.startsWith("+"))!;
  const listed = drawnTexts.filter((t) => /^c\d+$/.test(t)).length;
  expect(more).toBe(`+${30 - listed} more`);
});
