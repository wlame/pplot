import { expect, test } from "bun:test";
import { buildLinks } from "../../src/core/links";
import { dependencyMatrix } from "../../src/core/matrix";
import { buildIndex } from "../../src/core/tree";
import type { CompiledMap } from "../../src/core/types";
import { matrixSvg } from "../../src/viewer/matrix-export";
import { buildMatrixView, describeMatrix, matrixSummary } from "../../src/viewer/matrix-view";
import { SVG_NS } from "../../src/viewer/sequence-view";
import { LIGHT_THEME } from "../../src/viewer/theme";
import { n } from "../fixtures";

/**
 * A shop of four parts. The page calls the api twice, the api and the worker lead to each
 * other, and a client outside the shop calls the page.
 */
function shop(): CompiledMap {
  return {
    version: 1,
    nodes: [
      n("s", { label: "Shop" }),
      n("s/web"),
      n("s/api", { label: "<b>api</b>" }),
      n("s/api/routes"),
      n("s/api/model"),
      n("s/worker"),
      n("s/store"),
      n("client"),
    ],
    links: [
      { from: "s/web", to: "s/api", label: "GET /orders" },
      { from: "s/web", to: "s/api/routes", label: "POST /orders" },
      { from: "s/api", to: "s/worker", label: "start job" },
      { from: "s/worker", to: "s/api" },
      { from: "s/api/routes", to: "s/api/model" },
      { from: "s/worker", to: "s/store" },
      { from: "client", to: "s/web" },
    ],
  };
}

/** Builds the picture in the simulated DOM. */
function build(map = shop()) {
  const index = buildIndex(map);
  const links = buildLinks(index, map);
  const model = dependencyMatrix(index, links, 0)!;
  const items: number[] = [];
  const cells: Array<[number, number]> = [];
  const svg = buildMatrixView(
    {
      model,
      title: "Shop",
      ...describeMatrix(index, links, map.links ?? [], model),
      onChooseItem: (item) => items.push(item),
      onChooseCell: (row, column) => cells.push([row, column]),
    },
    (name) => document.createElementNS(SVG_NS, name) as SVGElement,
  );
  document.body.append(svg);
  const names = (kind: string) =>
    [...svg.querySelectorAll<SVGTextElement>(`text.name.${kind}`)].map((t) => t.textContent);
  const filled = () =>
    [...svg.querySelectorAll<SVGGElement>("g.cell.filled")].map((g) => ({
      group: g,
      kind: g.getAttribute("class")!,
      count: g.querySelector(".count")!.textContent,
      title: g.querySelector("title")!.textContent,
    }));
  const cell = (title: string) => filled().find((c) => c.title!.startsWith(title))!;
  const lit = () =>
    [...svg.querySelectorAll<SVGTextElement>("text.name.on")].map(
      (t) => `${t.classList.contains("row") ? "row" : "column"} ${t.textContent}`,
    );
  return { svg, model, items, cells, names, filled, cell, lit };
}

test("the picture has a name per row and per column, and a square per pair", () => {
  const { svg, names, filled } = build();
  // The order of use, and one more row and column for the links across the border.
  expect(names("row")).toEqual(["web", "<b>api</b>", "worker", "store", "outside"]);
  expect(names("column")).toEqual(names("row"));
  // Four items: sixteen squares, and four each for the outside.
  expect(svg.querySelectorAll("g.cell").length).toBe(24);
  expect(filled().map((c) => `${c.title} [${c.count}]`)).toEqual([
    "web to <b>api</b>: 2 links (GET /orders, POST /orders) [2]",
    "From outside Shop to web: 1 link [1]",
    "Inside <b>api</b>: 1 link [1]",
    "<b>api</b> to worker: 1 link (start job). Part of a cycle [1]",
    "worker to <b>api</b>: 1 link. Part of a cycle [1]",
    "worker to store: 1 link [1]",
  ]);
  // A label of the map is text, never markup.
  expect(svg.querySelector("b")).toBeNull();
  expect(svg.getAttribute("aria-label")).toBe("Links between the items of Shop");
});

test("the squares of a cycle have their class, and more links give a stronger fill", () => {
  const { cell } = build();
  expect(cell("<b>api</b> to worker").kind).toContain("cyclic");
  expect(cell("worker to <b>api</b>").kind).toContain("cyclic");
  expect(cell("web to").kind).not.toContain("cyclic");
  const strength = (title: string) =>
    Number(
      /fill-opacity: ([\d.]+)/.exec(
        cell(title).group.querySelector("rect")!.getAttribute("style")!,
      )![1],
    );
  expect(strength("web to")).toBeGreaterThan(strength("worker to store"));
  // The diagonal and the outside have the quiet fill of the style rules.
  expect(cell("Inside").group.querySelector("rect")!.getAttribute("style")).toBeNull();
});

test("pointing at a square marks the names of its row and its column", () => {
  const { cell, lit } = build();
  cell("web to").group.dispatchEvent(new Event("pointerenter"));
  expect(lit()).toEqual(["row web", "column <b>api</b>"]);
  cell("web to").group.dispatchEvent(new Event("pointerleave"));
  expect(lit()).toEqual([]);
  cell("worker to store").group.dispatchEvent(new Event("focus"));
  expect(lit()).toEqual(["row worker", "column store"]);
  cell("worker to store").group.dispatchEvent(new Event("blur"));
  expect(lit()).toEqual([]);
});

test("a press on a square asks for its arrow, on a name or the diagonal for the item", () => {
  const { svg, cell, items, cells } = build();
  cell("web to").group.dispatchEvent(new Event("click"));
  cell("worker to store").group.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Enter", cancelable: true }),
  );
  expect(cells).toEqual([
    [0, 1],
    [2, 3],
  ]);
  cell("Inside").group.dispatchEvent(new Event("click"));
  svg.querySelectorAll("text.name.row")[2]!.dispatchEvent(new Event("click"));
  svg
    .querySelectorAll("text.name.column")[3]!
    .dispatchEvent(new KeyboardEvent("keydown", { key: " ", cancelable: true }));
  expect(items).toEqual([1, 2, 3]);
  // The outside has nothing to show on the map, and another key does nothing.
  cell("From outside").group.dispatchEvent(new Event("click"));
  cell("web to").group.dispatchEvent(new KeyboardEvent("keydown", { key: "a" }));
  expect(cells.length).toBe(2);
  expect(items.length).toBe(3);
  expect(cell("From outside").group.getAttribute("tabindex")).toBeNull();
});

test("a container whose links stay inside has no row for the outside", () => {
  const map = shop();
  map.links = map.links!.filter((link) => link.from !== "client");
  const { names, model } = build(map);
  expect(names("row")).toEqual(["web", "<b>api</b>", "worker", "store"]);
  expect(matrixSummary(model)).toBe(
    "4 items, 5 links between them. 1 group of items leads to each other: the framed squares.",
  );
  map.links = map.links!.filter((link) => link.from !== "s/worker" || link.to !== "s/api");
  expect(matrixSummary(build(map).model)).toBe("4 items, 4 links between them. No cycles.");
});

test("the picture as a file has its colours, escaped names, and no behaviour", () => {
  const text = matrixSvg(shop(), { node: "s", theme: LIGHT_THEME })!;
  expect(text.startsWith("<svg")).toBe(true);
  expect(text).toContain(`xmlns="${SVG_NS}"`);
  expect(text).toContain(LIGHT_THEME.accent);
  expect(text).toContain(LIGHT_THEME.status.warn);
  expect(text).toContain("&lt;b&gt;api&lt;/b&gt;");
  expect(text).not.toContain("<b>");
  expect(text).not.toContain("tabindex");
  expect(matrixSvg(shop(), { node: "nowhere", theme: LIGHT_THEME })).toBeNull();
  expect(matrixSvg(shop(), { node: "s/store", theme: LIGHT_THEME })).toBeNull();
});
