import { expect, test } from "bun:test";
import { buildLinks } from "../../src/core/links";
import { lanePaths } from "../../src/core/paths";
import { buildIndex } from "../../src/core/tree";
import type { CompiledMap } from "../../src/core/types";
import { pathsSvg } from "../../src/viewer/paths-export";
import { buildPathsView, describePaths } from "../../src/viewer/paths-view";
import { SVG_NS } from "../../src/viewer/sequence-view";
import { LIGHT_THEME } from "../../src/viewer/theme";
import { n } from "../fixtures";

/** Three lanes: two symptoms, two signals, two places to look; one place has a web address. */
function triage(): CompiledMap {
  return {
    version: 1,
    nodes: [
      n("t", { label: "Triage", layout: { lanes: ["Symptom", "Signal", "Look at"] } }),
      n("t/slow", { lane: "Symptom", summary: "Requests take long." }),
      n("t/crash", { lane: "Symptom" }),
      n("t/queue", { lane: "Signal" }),
      n("t/memory", { lane: "Signal", label: "<b>memory</b>" }),
      n("t/workers", { lane: "Look at", url: "https://example.com/runbook/workers" }),
      n("t/limits", { lane: "Look at", url: "javascript:alert(1)" }),
    ],
    links: [
      { from: "t/slow", to: "t/queue", label: "backlog grows" },
      { from: "t/slow", to: "t/memory" },
      { from: "t/crash", to: "t/memory" },
      { from: "t/queue", to: "t/workers" },
      { from: "t/memory", to: "t/limits" },
    ],
  };
}

/** Builds the picture in the simulated DOM. */
function build(options: { pinned?: number | null } = {}) {
  const map = triage();
  const index = buildIndex(map);
  const links = buildLinks(index, map);
  const model = lanePaths(index, links, 0)!;
  const pins: Array<number | null> = [];
  const chosen: number[] = [];
  const svg = buildPathsView(
    {
      model,
      title: "Triage",
      pinned: options.pinned ?? null,
      ...describePaths(index, links, map.links ?? [], model),
      onPin: (item) => pins.push(item),
      onChoose: (item) => chosen.push(item),
    },
    (name) => document.createElementNS(SVG_NS, name) as SVGElement,
  );
  document.body.append(svg);
  const items = [...svg.querySelectorAll<SVGGElement>("g.item")];
  const item = (label: string) =>
    items.find((g) => g.querySelector(".label")!.textContent === label)!;
  const lit = () =>
    items
      .filter((g) => g.classList.contains("on"))
      .map((g) => g.querySelector(".label")!.textContent);
  const litEdges = () =>
    [...svg.querySelectorAll("path.edge.on")].map(
      (path) => path.querySelector("title")!.textContent,
    );
  return { svg, items, item, lit, litEdges, pins, chosen };
}

test("the picture has a heading per lane, a name per item and a line per pair of items", () => {
  const { svg, items } = build();
  expect(svg.getAttribute("aria-label")).toBe("Paths through Triage");
  expect([...svg.querySelectorAll("text.heading")].map((t) => t.textContent)).toEqual([
    "Symptom",
    "Signal",
    "Look at",
  ]);
  expect(
    items.map((g) => [g.querySelector(".label")!.textContent, g.getAttribute("class")]),
  ).toEqual([
    ["slow", "item first"],
    ["crash", "item first"],
    ["queue", "item middle"],
    // A name from the map is text, never markup.
    ["<b>memory</b>", "item middle"],
    ["workers", "item last"],
    ["limits", "item last"],
  ]);
  expect(svg.querySelector("b")).toBeNull();
  expect([...svg.querySelectorAll("path.edge title")].map((t) => t.textContent)).toEqual([
    "slow to queue: backlog grows",
    "slow to <b>memory</b>",
    "crash to <b>memory</b>",
    "queue to workers",
    "<b>memory</b> to limits",
  ]);
  // No boxes: the first and the last column have dots, a middle name stands on a rule.
  expect(svg.querySelectorAll("circle.dot").length).toBe(4);
  expect(svg.querySelectorAll("path.rule").length).toBe(2);
  // The tooltip of an item is its name and its summary.
  expect(items[0]!.querySelector("title")!.textContent).toBe("slow. Requests take long.");
});

test("only a safe web address becomes a link", () => {
  const { svg } = build();
  const links = [...svg.querySelectorAll("a")];
  expect(links.map((a) => [a.getAttribute("href"), a.getAttribute("rel")])).toEqual([
    ["https://example.com/runbook/workers", "noopener noreferrer"],
  ]);
});

test("pointing at a name, or giving it the focus, shows the paths through it", () => {
  const { item, lit, litEdges } = build();
  expect(lit()).toEqual([]);
  item("slow").dispatchEvent(new Event("pointerenter"));
  expect(lit()).toEqual(["slow", "queue", "<b>memory</b>", "workers", "limits"]);
  expect(litEdges()).toHaveLength(4);
  item("slow").dispatchEvent(new Event("pointerleave"));
  expect(lit()).toEqual([]);
  // From the middle: what leads to it and what it leads to, not the other signal.
  item("queue").dispatchEvent(new Event("focus"));
  expect(lit()).toEqual(["slow", "queue", "workers"]);
  expect(litEdges().sort()).toEqual(["queue to workers", "slow to queue: backlog grows"]);
  item("queue").dispatchEvent(new Event("blur"));
  expect(lit()).toEqual([]);
});

test("a click keeps the paths shown, a second click lets them go, and pointing wins meanwhile", () => {
  const { item, lit, pins } = build();
  item("crash").dispatchEvent(new MouseEvent("click", { bubbles: true }));
  expect(pins).toEqual([1]);
  expect(item("crash").getAttribute("aria-pressed")).toBe("true");
  expect(item("crash").classList.contains("pinned")).toBe(true);
  expect(lit()).toEqual(["crash", "<b>memory</b>", "limits"]);
  // Pointing at another name shows its paths; leaving it brings the kept ones back.
  item("workers").dispatchEvent(new Event("pointerenter"));
  expect(lit()).toEqual(["slow", "queue", "workers"]);
  item("workers").dispatchEvent(new Event("pointerleave"));
  expect(lit()).toEqual(["crash", "<b>memory</b>", "limits"]);
  item("crash").dispatchEvent(new MouseEvent("click", { bubbles: true }));
  expect(pins).toEqual([1, null]);
  expect(lit()).toEqual([]);
});

test("a double click or Enter asks for the item on the map; Space keeps its paths; a link does neither", () => {
  const { svg, item, pins, chosen } = build();
  item("queue").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
  item("limits").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  expect(chosen).toEqual([2, 5]);
  item("limits").dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
  expect(pins).toEqual([5]);
  item("limits").dispatchEvent(new KeyboardEvent("keydown", { key: "x", bubbles: true }));
  svg.querySelector("a")!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  expect(pins).toEqual([5]);
  expect(chosen).toEqual([2, 5]);
});

test("the lines of the shown paths lie over the other lines", () => {
  const { svg, item } = build();
  item("crash").dispatchEvent(new Event("pointerenter"));
  const order = [...svg.querySelectorAll("path.edge")].map((path) => path.classList.contains("on"));
  // All quiet lines first, then the lines of the paths.
  expect(order).toEqual([false, false, false, true, true]);
});

test("the picture as a file has its colours and the kept paths, and no behaviour", () => {
  const text = pathsSvg(triage(), { node: "t", pinned: "t/crash", theme: LIGHT_THEME })!;
  expect(text.startsWith("<svg")).toBe(true);
  expect(text).toContain(`xmlns="${SVG_NS}"`);
  expect(text).toContain(LIGHT_THEME.accent);
  expect(text).toContain(LIGHT_THEME.background);
  // A name from the map is escaped.
  expect(text).toContain("&lt;b&gt;memory&lt;/b&gt;");
  expect(text).not.toContain("<b>");
  expect(text).toContain('class="item first on pinned"');
  expect(text.match(/class="edge on"/g)).toHaveLength(2);
  // Nothing is a button in a file.
  expect(text).not.toContain("tabindex");
  expect(pathsSvg(triage(), { node: "t/slow", theme: LIGHT_THEME })).toBeNull();
  expect(pathsSvg(triage(), { node: "gone", theme: LIGHT_THEME })).toBeNull();
});
