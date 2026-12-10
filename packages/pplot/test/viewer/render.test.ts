import { expect, test } from "bun:test";
import { applyZoom, fitNode } from "../../src/core/camera";
import { resolveKinds } from "../../src/core/kinds";
import { computeLayout } from "../../src/core/layout/compute";
import { buildIndex, ROOT } from "../../src/core/tree";
import type { CompiledMap } from "../../src/core/types";
import { DEFAULT_DETAIL } from "../../src/core/detail";
import { createRenderCaches, drawFrame, type Frame } from "../../src/viewer/render";
import { ARROW_HIT_PX, arrowAt } from "../../src/viewer/render-links";
import { DARK_THEME, LIGHT_THEME } from "../../src/viewer/theme";
import { n, shopMap } from "../fixtures";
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

test("an arrow is found near its line and not far from it", () => {
  const shapes = [
    { key: 7, points: [0, 0, 50, 0, 50, 40, 100, 40] }, // a right-angle arrow with two corners
    { key: 9, points: [0, 100, 100, 100] },
  ];
  expect(arrowAt(shapes, 25, 3)).toBe(7); // on the first piece
  expect(arrowAt(shapes, 53, 20)).toBe(7); // beside the middle piece
  expect(arrowAt(shapes, 80, 40 + ARROW_HIT_PX - 1)).toBe(7);
  expect(arrowAt(shapes, 80, 15)).toBeNull(); // in the corner's open space
  expect(arrowAt(shapes, 50, 98)).toBe(9);
  expect(arrowAt(shapes, -3, 0)).toBe(7); // just before the start
  expect(arrowAt([], 0, 0)).toBeNull();
  expect(arrowAt([{ key: 1, points: [5, 5] }], 5, 5)).toBeNull(); // a single point is no line
});

test("the frame of a fully open plain container fades, and a tinted area keeps its background", () => {
  // One container that fills the view: it is fully open.
  const alphasFor = (kind: string) => {
    const ctx = fakeContext();
    const map: CompiledMap = {
      version: 1,
      nodes: [
        { id: "p", kind },
        { id: "p/a", parentId: "p" },
      ],
    };
    drawFrame(ctx, frameFor(map), createRenderCaches());
    // The alpha that is set just before the first card is filled. The fills before the
    // first card's outline belong to the ground texture.
    const firstCard = ctx.calls.findIndex((c) => c.op === "roundRect");
    const firstFill = ctx.calls.findIndex((c, i) => i > firstCard && c.op === "fill");
    const before = ctx.calls.slice(0, firstFill).filter((c) => c.op === "set globalAlpha");
    return before[before.length - 1]!.args[0] as number;
  };
  expect(alphasFor("service")).toBe(0); // the fill of the open container is gone
  expect(alphasFor("area")).toBe(1); // the tint stays
});

test("an open tinted area shows the ground texture over its tint, clipped to the area", () => {
  const drawn = (kind: string, count: number) => {
    const ctx = fakeContext();
    const nodes: CompiledMap["nodes"] = [];
    for (let i = 0; i < count; i++)
      nodes.push({ id: `p${i}`, kind }, { id: `p${i}/a`, parentId: `p${i}` });
    drawFrame(ctx, frameFor({ version: 1, nodes }), createRenderCaches());
    return ctx;
  };
  // One area that fills the view is fully open: the texture is drawn again inside it.
  const open = drawn("area", 1);
  const clip = open.calls.findIndex((c) => c.op === "clip");
  expect(clip).toBeGreaterThan(-1);
  const tint = open.calls.findIndex(
    (c) => c.op === "set fillStyle" && c.args[0] === LIGHT_THEME.tints.gray,
  );
  expect(tint).toBeLessThan(clip); // over the tint, not under it
  const afterClip = open.calls.slice(clip);
  expect(
    afterClip.some((c) => c.op === "set fillStyle" && c.args[0] === LIGHT_THEME.groundColor),
  ).toBe(true);
  // The border is drawn on the card's outline again after the texture.
  const restore = afterClip.findIndex((c) => c.op === "restore");
  expect(afterClip.slice(restore).find((c) => c.op === "roundRect" || c.op === "stroke")!.op).toBe(
    "roundRect",
  );
  // A plain container lets the ground show through its fading frame; it needs no clip.
  expect(drawn("service", 1).calls.some((c) => c.op === "clip")).toBe(false);
  // Closed areas are cards: no texture on them.
  expect(drawn("area", 25).calls.some((c) => c.op === "clip")).toBe(false);
});

// ---- Shapes of kinds ---------------------------------------------------------------

/** Draws a map of top-level cards and returns the recorded canvas calls. */
function drawCards(nodes: CompiledMap["nodes"]): FakeContext {
  const ctx = fakeContext();
  drawFrame(ctx, frameFor({ version: 1, nodes }), createRenderCaches());
  return ctx;
}

test("a person has a mark of a head and shoulders", () => {
  const ctx = drawCards([n("customer", { kind: "person" })]);
  // The head is a circle, the shoulders half an ellipse.
  expect(ctx.calls.some((c) => c.op === "ellipse" && c.args[5] === Math.PI)).toBe(true);
});

test("pseudo-states are symbols: a dot, a ring, a diamond with its label, and no card", () => {
  const ctx = drawCards([
    n("start", { kind: "initial" }),
    n("end", { kind: "final" }),
    n("check", { kind: "choice", label: "paid?" }),
  ]);
  // No rounded card body: the background, the ground and the symbols only.
  expect(ctx.calls.filter((c) => c.op === "roundRect")).toHaveLength(0);
  // The dot is one circle; the ring is a circle and a dot; the diamond is a path of lines.
  expect(ctx.calls.filter((c) => c.op === "arc").length).toBe(3);
  expect(ctx.calls.some((c) => c.op === "fillText" && c.args[0] === "paid?")).toBe(true);
  // Their ids are not written beside them.
  expect(ctx.calls.some((c) => c.op === "fillText" && c.args[0] === "start")).toBe(false);
});

test("a database card has a lid, and a file card a folded corner and a type chip", () => {
  const database = drawCards([n("db", { kind: "database" }), n("plain")]);
  expect(database.calls.filter((c) => c.op === "ellipse")).toHaveLength(1);
  const file = drawCards([n("app.ts", { kind: "file" }), n("plain")]);
  expect(file.calls.some((c) => c.op === "ellipse")).toBe(false);
  expect(texts(file)).toContain("TS");
  // The chip takes the place of the kind mark, so the name is still there.
  expect(texts(file)).toContain("app.ts");
});

test("a topic card has strongly rounded corners, and an external card a dashed border", () => {
  const radiusOfFirstCard = (ctx: FakeContext) =>
    ctx.calls.find((c) => c.op === "roundRect")!.args as number[];
  const [, , , pillHeight, pillRadius] = radiusOfFirstCard(drawCards([n("t", { kind: "topic" })]));
  expect(pillRadius).toBeCloseTo(pillHeight! * 0.3, 6);
  const [, , , height, radius] = radiusOfFirstCard(drawCards([n("p")]));
  expect(radius).toBeLessThan(height! * 0.1);
  const dashes = (ctx: FakeContext) =>
    ctx.calls.filter((c) => c.op === "setLineDash" && (c.args[0] as number[]).length > 0);
  expect(dashes(drawCards([n("x", { kind: "external" })]))).toHaveLength(1);
  expect(dashes(drawCards([n("p")]))).toHaveLength(0);
});

test("a table card lists its fields with their types, and says how many do not fit", () => {
  const fields = Array.from({ length: 40 }, (_, i) => ({ name: `column_${i}`, type: "text" }));
  const ctx = drawCards([n("orders", { kind: "table", fields })]);
  const drawn = texts(ctx);
  expect(drawn).toContain("column_0");
  expect(drawn).toContain("text");
  const more = drawn.find((t) => typeof t === "string" && /^\+\d+ more$/.test(t));
  expect(more).toBeDefined();
  expect(drawn).not.toContain("column_39");
});

// ---- Lanes -------------------------------------------------------------------------

test("an open container with lanes shows a band and the name of every lane", () => {
  const map: CompiledMap = {
    version: 1,
    nodes: [
      n("p"),
      n("p/a", { lane: "Ingest" }),
      n("p/b", { lane: "Serve" }),
      n("p/c", { lane: "Serve" }),
      n("p/d"),
    ],
  };
  const ctx = fakeContext();
  drawFrame(ctx, frameFor(map), createRenderCaches());
  expect(texts(ctx)).toContain("Ingest");
  expect(texts(ctx)).toContain("Serve");
  // One name per lane, and no band for the child without a lane.
  expect(texts(ctx).filter((text) => text === "Serve")).toHaveLength(1);
  // Among many other items the container is small and closed: it shows no lanes.
  const crowded: CompiledMap = {
    version: 1,
    nodes: [...map.nodes, ...Array.from({ length: 40 }, (_, i) => n(`other${i}`))],
  };
  const closed = fakeContext();
  drawFrame(closed, frameFor(crowded), createRenderCaches());
  expect(texts(closed)).toContain("p");
  expect(texts(closed)).not.toContain("Ingest");
});

// ---- The ground texture ------------------------------------------------------------

/** Draws the shop map with a changed theme and returns the marks of the ground texture. */
function groundMarks(change: Partial<typeof LIGHT_THEME>) {
  const ctx = fakeContext();
  const frame = frameFor(shopMap());
  drawFrame(ctx, { ...frame, theme: { ...LIGHT_THEME, ...change } }, createRenderCaches());
  // The marks are the plain rectangles that are drawn before the first card.
  const firstCard = ctx.calls.findIndex((c) => c.op === "roundRect");
  return ctx.calls.slice(0, firstCard).filter((c) => c.op === "rect");
}

test("the ground has a texture of small marks in its own colour", () => {
  const dots = groundMarks({});
  expect(dots.length).toBeGreaterThan(50);
  for (const dot of dots) expect(dot.args[2]).toBe(dot.args[3]); // dots are square
  const ctx = fakeContext();
  drawFrame(ctx, frameFor(shopMap()), createRenderCaches());
  expect(fills(ctx)).toContain(LIGHT_THEME.groundColor);
});

test("the pattern and its spacing follow the theme, and none leaves the ground plain", () => {
  expect(groundMarks({ ground: "none" })).toHaveLength(0);
  const dots = groundMarks({ ground: "dots" });
  // A grid has one long line per column and per row: far fewer marks than dots.
  const lines = groundMarks({ ground: "grid" });
  expect(lines.length).toBeGreaterThan(4);
  expect(lines.length).toBeLessThan(dots.length / 4);
  expect(lines.some((line) => line.args[3] === VP.height)).toBe(true);
  expect(lines.some((line) => line.args[2] === VP.width)).toBe(true);
  // A cross is two marks per place.
  expect(groundMarks({ ground: "cross" }).length).toBe(dots.length * 2);
  // A larger spacing gives fewer marks.
  expect(groundMarks({ groundSize: 96 }).length).toBeLessThan(dots.length / 4);
});

// ---- Status and owner --------------------------------------------------------------

test("a status is a dot in its colour right after the title", () => {
  const ctx = drawCards([n("api", { status: "error" }), n("plain")]);
  expect(fills(ctx)).toContain(LIGHT_THEME.status.error);
  expect(fills(ctx)).not.toContain(LIGHT_THEME.status.ok);
  // The dot is a full circle that is drawn after the title's text.
  const title = ctx.calls.findIndex((c) => c.op === "fillText" && c.args[0] === "api");
  const colour = ctx.calls.findIndex(
    (c) => c.op === "set fillStyle" && c.args[0] === LIGHT_THEME.status.error,
  );
  expect(colour).toBeGreaterThan(title);
  const dot = ctx.calls.slice(colour).find((c) => c.op === "arc")!;
  expect(dot.args[4]).toBe(Math.PI * 2);
  expect(drawCards([n("api", { status: "nonsense" })]).calls.some((c) => c.op === "arc")).toBe(
    false,
  );
});

test("a card that is too small for its title still shows its status", () => {
  // Many cards on one level: each is far too small for text.
  const nodes = Array.from({ length: 400 }, (_, i) =>
    n(`s${i}`, i === 7 ? { status: "warn" } : {}),
  );
  const ctx = drawCards(nodes);
  expect(texts(ctx)).not.toContain("s7");
  expect(fills(ctx)).toContain(LIGHT_THEME.status.warn);
  expect(ctx.calls.filter((c) => c.op === "arc")).toHaveLength(1);
});

test("an owner is a chip with initials at the bottom of the card", () => {
  const ctx = drawCards([
    n("orders", { owner: { name: "Orders team" }, stats: [{ label: "endpoints", value: 12 }] }),
    n("pay", { owner: { name: "Payments team", initials: "PAY" } }),
  ]);
  expect(texts(ctx)).toContain("OT");
  expect(texts(ctx)).toContain("PAY");
  expect(texts(ctx)).toContain("endpoints 12"); // the counters follow the chip
  expect(texts(ctx)).not.toContain("Orders team"); // the full name is in the tooltip and panel
});
