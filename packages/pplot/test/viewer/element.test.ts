import { afterEach, expect, test } from "bun:test";
import "../../src/define";
import { fitNode, nodePlacement } from "../../src/core/camera";
import { computeLayout } from "../../src/core/layout/compute";
import { buildIndex, ROOT } from "../../src/core/tree";
import type { CompiledMap, Problem } from "../../src/core/types";
import { formatPayload, type PplotMapElement, safeHref } from "../../src/viewer/element";
import { DARK_THEME, LIGHT_THEME, themeCss } from "../../src/viewer/theme";
import { deepMap, n, shopMap } from "../fixtures";
import { contextOf, observersFor, triggerResize } from "../setup-dom";
import type { FakeContext } from "./fake-context";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  document.body.replaceChildren();
});

const make = () => document.body.appendChild(document.createElement("pplot-map"));
const statusText = (el: PplotMapElement) =>
  el.shadowRoot!.querySelector("[part=status]")!.textContent;
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const drewText = (el: PplotMapElement) => contextOf(el).calls.some((c) => c.op === "fillText");

test("a new element is empty", () => {
  const el = make();
  expect(el.status).toBe("empty");
  expect(el.data).toBeNull();
  expect(statusText(el)).toBe("No map data.");
});

test("valid data makes the element ready and draws after a size arrives", async () => {
  const el = make();
  el.data = shopMap();
  expect(el.status).toBe("ready");
  expect(el.shadowRoot!.querySelector<HTMLElement>("[part=status]")!.hidden).toBe(true);
  triggerResize(el, 1000, 600);
  await nextFrame();
  expect(drewText(el)).toBe(true);
});

test("setting data to null returns to the empty state", () => {
  const el = make();
  el.data = shopMap();
  el.data = null;
  expect(el.status).toBe("empty");
  expect(el.data).toBeNull();
});

test("invalid data shows the error state and fires data-error once", () => {
  const el = make();
  const seen: Problem[][] = [];
  document.body.addEventListener("data-error", (e) =>
    seen.push((e as CustomEvent).detail.problems),
  );
  el.data = { version: 1, nodes: [n("a"), n("a")] } as CompiledMap;
  expect(el.status).toBe("error");
  expect(el.data).toBeNull();
  expect(seen).toHaveLength(1);
  expect(seen[0]![0]!.code).toBe("duplicate-id");
  expect(statusText(el)).toStartWith("This map could not be loaded. ");
});

test("the status text never becomes markup", () => {
  const el = make();
  el.data = { version: 1, nodes: [n("ok"), { id: "<b>x</b>" }] } as CompiledMap;
  expect(statusText(el)).toContain("<b>x</b>");
  expect(el.shadowRoot!.querySelector("[part=status] b")).toBeNull();
});

test("an own data property set before upgrade is picked up on connect", () => {
  const el = document.createElement("pplot-map");
  // A page that sets `data` before the class is registered creates a plain own property.
  Object.defineProperty(el, "data", {
    value: shopMap(),
    configurable: true,
    writable: true,
    enumerable: true,
  });
  document.body.appendChild(el);
  expect(el.status).toBe("ready");
  expect(Object.hasOwn(el, "data")).toBe(false);
});

test("src loads a map, and the last src wins when responses arrive out of order", async () => {
  const pending: Array<(r: Response) => void> = [];
  globalThis.fetch = (() =>
    new Promise<Response>((resolve) => pending.push(resolve))) as unknown as typeof fetch;
  const el = make();
  el.src = "first.json";
  el.src = "second.json";
  expect(el.status).toBe("loading");
  expect(statusText(el)).toBe("Loading map…");
  pending[1]!(Response.json({ version: 1, nodes: [n("second")] }));
  await settle();
  pending[0]!(Response.json({ version: 1, nodes: [n("first")] }));
  await settle();
  expect(el.status).toBe("ready");
  expect(el.data!.nodes[0]!.id).toBe("second");
});

test("an src attribute present before connecting is loaded on connect", async () => {
  globalThis.fetch = (() =>
    Promise.resolve(Response.json({ version: 1, nodes: [n("x")] }))) as unknown as typeof fetch;
  const el = document.createElement("pplot-map");
  el.setAttribute("src", "map.json");
  expect(el.status).toBe("empty");
  document.body.appendChild(el);
  expect(el.status).toBe("loading");
  await settle();
  expect(el.data!.nodes[0]!.id).toBe("x");
});

test("assigning data cancels a running src load", async () => {
  const pending: Array<(r: Response) => void> = [];
  globalThis.fetch = (() =>
    new Promise<Response>((resolve) => pending.push(resolve))) as unknown as typeof fetch;
  const el = make();
  el.src = "slow.json";
  el.data = shopMap();
  pending[0]!(Response.json({ version: 1, nodes: [n("late")] }));
  await settle();
  expect(el.data!.nodes[0]!.id).toBe("a");
});

test.each([
  ["a 404", () => Promise.resolve(new Response("no", { status: 404 }))],
  ["invalid JSON", () => Promise.resolve(new Response("{oops"))],
  ["a network failure", () => Promise.reject(new TypeError("offline"))],
])("%s gives the error state with load-failed", async (_name, impl) => {
  globalThis.fetch = impl as unknown as typeof fetch;
  const el = make();
  let code = "";
  el.addEventListener("data-error", (e) => {
    code = (e as CustomEvent).detail.problems[0].code;
  });
  el.src = "x.json";
  await settle();
  expect(el.status).toBe("error");
  expect(code).toBe("load-failed");
});

test("a zero-size element does not throw, and it fits when a size arrives", async () => {
  const el = make();
  el.data = shopMap();
  triggerResize(el, 0, 0);
  await el.fit();
  await el.zoomBy(2);
  await nextFrame();
  expect(drewText(el)).toBe(false);
  triggerResize(el, 800, 500);
  await nextFrame();
  expect(drewText(el)).toBe(true);
});

test("an element without data paints only the background", async () => {
  const el = make();
  triggerResize(el, 400, 300);
  await nextFrame();
  expect(contextOf(el).calls.some((c) => c.op === "fillRect")).toBe(true);
  expect(drewText(el)).toBe(false);
});

test("removing the element releases frames, observers and requests", async () => {
  const el = make();
  el.data = shopMap();
  triggerResize(el, 800, 500);
  expect(observersFor(el)).toHaveLength(1);
  el.remove();
  const before = contextOf(el).calls.length;
  await nextFrame();
  expect(contextOf(el).calls.length).toBe(before);
  expect(observersFor(el)).toHaveLength(0);
});

test("an element that is connected again works again", async () => {
  const el = make();
  el.data = shopMap();
  el.remove();
  document.body.appendChild(el);
  triggerResize(el, 800, 500);
  await nextFrame();
  expect(el.status).toBe("ready");
  expect(drewText(el)).toBe(true);
});

test("two elements are independent", () => {
  const [one, two] = [make(), make()];
  one.data = shopMap();
  expect(two.status).toBe("empty");
});

test("the wheel zooms about the pointer and prevents page scrolling", async () => {
  const el = make();
  el.data = shopMap();
  triggerResize(el, 1000, 600);
  await nextFrame();
  const before = contextOf(el).calls.length;
  const event = new WheelEvent("wheel", {
    deltaY: -100,
    clientX: 500,
    clientY: 300,
    cancelable: true,
  });
  el.shadowRoot!.querySelector("canvas")!.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
  await nextFrame();
  expect(contextOf(el).calls.length).toBeGreaterThan(before);
});

test("dragging with the pointer redraws the map", async () => {
  const el = make();
  el.data = shopMap();
  triggerResize(el, 1000, 600);
  await nextFrame();
  const canvas = el.shadowRoot!.querySelector("canvas")!;
  const before = contextOf(el).calls.length;
  const pointer = (type: string, x: number, y: number) =>
    canvas.dispatchEvent(
      new PointerEvent(type, { pointerId: 1, clientX: x, clientY: y, button: 0 }),
    );
  pointer("pointerdown", 100, 100);
  pointer("pointermove", 160, 130);
  pointer("pointerup", 160, 130);
  await nextFrame();
  expect(contextOf(el).calls.length).toBeGreaterThan(before);
});

test("zoomBy and fit resolve, and input does nothing after removal", async () => {
  const el = make();
  el.data = shopMap();
  triggerResize(el, 1000, 600);
  await el.zoomBy(2);
  await el.fit();
  const canvas = el.shadowRoot!.querySelector("canvas")!;
  el.remove();
  const event = new WheelEvent("wheel", { deltaY: -100, cancelable: true });
  canvas.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(false);
});

// ---- Flights, selection and view state -------------------------------------

/** A sized, ready element whose camera moves are instant. */
async function ready(map: CompiledMap = shopMap()) {
  const el = make();
  el.setAttribute("no-animation", "");
  // Most tests locate and count arrows by the single curve call of the curved style. The
  // right-angle default has its own tests further down.
  el.setAttribute("link-style", "curved");
  el.data = map;
  triggerResize(el, 1000, 600);
  await nextFrame();
  return el;
}

/** Collects the events of one type that reach the document body. */
function listen(type: string): CustomEvent[] {
  const seen: CustomEvent[] = [];
  document.body.addEventListener(type, (event) => seen.push(event as CustomEvent));
  return seen;
}

const canvasOf = (el: PplotMapElement) => el.shadowRoot!.querySelector("canvas")!;

/** Screen centre of a node in a 1000 by 600 element that shows the whole shop map. */
function centreOf(id: string): [number, number] {
  const index = buildIndex(shopMap());
  const { layout } = computeLayout(index);
  const p = nodePlacement(
    fitNode(index, layout, ROOT, { width: 1000, height: 600 }),
    index,
    layout,
    index.ixById.get(id)!,
  );
  return [p.left + p.width / 2, p.top + p.height / 2];
}

function click(el: PplotMapElement, x: number, y: number) {
  const init = { pointerId: 1, clientX: x, clientY: y, button: 0 };
  canvasOf(el).dispatchEvent(new PointerEvent("pointerdown", init));
  canvasOf(el).dispatchEvent(new PointerEvent("pointerup", init));
}

test("the view state describes the whole map after loading", async () => {
  const el = await ready();
  const view = el.getViewState()!;
  expect(view.node).toBeNull();
  expect(view.x).toBeCloseTo(0.5, 9);
  expect(view.y).toBeCloseTo(0.5, 9);
  expect(view.selected).toBeNull();
  expect(make().getViewState()).toBeNull();
});

test("flyTo moves the view onto the node and fires no view-change", async () => {
  const el = await ready();
  const overview = el.getViewState()!;
  const changes = listen("view-change");
  await el.flyTo("a/b");
  await nextFrame();
  const view = el.getViewState()!;
  expect(view).not.toEqual(overview); // which node describes the view depends on the layout
  expect(changes).toHaveLength(0);
  await el.flyTo("no/such/node");
  expect(el.getViewState()).toEqual(view);
});

test("an animated flight ends on the same view as an instant one", async () => {
  const instant = await ready();
  await instant.flyTo("a/b/d");
  const el = await ready();
  el.removeAttribute("no-animation");
  await el.flyTo("a/b/d");
  await nextFrame();
  const [a, b] = [el.getViewState()!, instant.getViewState()!];
  expect(a.node).toBe(b.node);
  expect(a.x).toBeCloseTo(b.x, 9);
  expect(a.w).toBeCloseTo(b.w, 9);
});

test("input interrupts a flight and settles its promise", async () => {
  const el = await ready();
  el.removeAttribute("no-animation");
  let settled = false;
  const flight = el.flyTo("a/b/d").then(() => {
    settled = true;
  });
  canvasOf(el).dispatchEvent(new WheelEvent("wheel", { deltaY: 10, cancelable: true }));
  await flight;
  expect(settled).toBe(true);
});

test("a saved view is restored, also before the map and the size exist", async () => {
  const source = await ready();
  await source.flyTo("a/b");
  source.select("a/c");
  const saved = JSON.parse(JSON.stringify(source.getViewState()));

  const el = make();
  el.setViewState(saved); // no data and no size yet
  el.data = shopMap();
  triggerResize(el, 1000, 600);
  await nextFrame();
  const restored = el.getViewState()!;
  expect(restored.node).toBe(saved.node);
  expect(restored.x).toBeCloseTo(saved.x, 9);
  expect(restored.y).toBeCloseTo(saved.y, 9);
  expect(restored.w).toBeCloseTo(saved.w, 9);
  expect(el.selected).toBe("a/c");
});

test("a saved view is independent of the element size", async () => {
  const source = await ready();
  await source.flyTo("a/b");
  const saved = source.getViewState()!;
  const el = make();
  el.data = shopMap();
  triggerResize(el, 500, 300);
  el.setViewState(saved);
  expect(el.getViewState()!.w).toBeCloseTo(saved.w, 9);
});

test.each([
  ["an unknown node", { node: "gone", x: 0.5, y: 0.5, w: 1 }],
  ["a number that is not finite", { node: null, x: Number.NaN, y: 0.5, w: 1 }],
  ["a width of zero", { node: null, x: 0.5, y: 0.5, w: 0 }],
])("a view with %s falls back to the whole map", async (_name, state) => {
  const el = await ready();
  const overview = el.getViewState();
  await el.flyTo("a/b");
  el.setViewState(state);
  expect(el.getViewState()).toEqual(overview);
});

test("up goes to the container around the current place, and to the whole map at the top", async () => {
  const el = await ready();
  const overview = el.getViewState();
  await el.flyTo("a/b");
  expect(el.getViewState()).not.toEqual(overview);
  await el.up();
  await el.up();
  await el.up();
  expect(el.getViewState()).toEqual(overview);
});

test("a click selects the node under the pointer and fires node-select once", async () => {
  const el = await ready();
  const selections = listen("node-select");
  click(el, ...centreOf("e"));
  expect(el.selected).toBe("e");
  expect(selections).toHaveLength(1);
  expect(selections[0]!.detail.id).toBe("e");
  expect(selections[0]!.detail.node.id).toBe("e");
  click(el, ...centreOf("e"));
  expect(selections).toHaveLength(1); // the same node again is not a change
  click(el, 3, 3); // empty space clears the selection
  expect(el.selected).toBeNull();
  expect(selections[1]!.detail).toEqual({ id: null, node: null });
});

test("a click on a closed container selects the container, not its hidden content", async () => {
  const el = await ready();
  click(el, ...centreOf("a/b/d"));
  expect(el.selected).toBe("a/b");
});

test("select from the page changes the selection without an event", async () => {
  const el = await ready();
  const selections = listen("node-select");
  el.select("a/c");
  expect(el.selected).toBe("a/c");
  el.select("unknown");
  expect(el.selected).toBeNull();
  expect(selections).toHaveLength(0);
});

test("a drag does not select", async () => {
  const el = await ready();
  const [x, y] = centreOf("e");
  const canvas = canvasOf(el);
  canvas.dispatchEvent(
    new PointerEvent("pointerdown", { pointerId: 1, clientX: x, clientY: y, button: 0 }),
  );
  canvas.dispatchEvent(
    new PointerEvent("pointermove", { pointerId: 1, clientX: x + 40, clientY: y }),
  );
  canvas.dispatchEvent(
    new PointerEvent("pointerup", { pointerId: 1, clientX: x + 40, clientY: y }),
  );
  expect(el.selected).toBeNull();
});

test("moving the pointer over a node fires node-hover, and leaving clears it", async () => {
  const el = await ready();
  const hovers = listen("node-hover");
  const [x, y] = centreOf("e");
  canvasOf(el).dispatchEvent(
    new PointerEvent("pointermove", { pointerId: 1, clientX: x, clientY: y }),
  );
  canvasOf(el).dispatchEvent(
    new PointerEvent("pointermove", { pointerId: 1, clientX: x + 1, clientY: y }),
  );
  canvasOf(el).dispatchEvent(new PointerEvent("pointerleave", { pointerId: 1 }));
  expect(hovers.map((h) => h.detail.id)).toEqual(["e", null]);
});

test("a double-click flies into the node and fires view-change", async () => {
  const reference = await ready();
  await reference.flyTo("e");
  const expected = reference.getViewState()!;

  const el = await ready();
  const changes = listen("view-change");
  const [x, y] = centreOf("e");
  canvasOf(el).dispatchEvent(
    new MouseEvent("dblclick", { clientX: x, clientY: y, cancelable: true }),
  );
  await nextFrame();
  const view = el.getViewState()!;
  expect(view.w).toBeLessThan(1); // zoomed in: the view is narrower than the whole map
  expect(view.x).toBeCloseTo(expected.x, 9);
  expect(view.w).toBeCloseTo(expected.w, 9);
  expect(changes).toHaveLength(1);
  expect(changes[0]!.detail.view.x).toBeCloseTo(expected.x, 9);
});

/** Drags the pointer over the canvas in several steps within one frame. */
function drag(el: PplotMapElement, from: [number, number], steps: Array<[number, number]>) {
  const canvas = canvasOf(el);
  const at = (type: string, [x, y]: [number, number]) =>
    canvas.dispatchEvent(
      new PointerEvent(type, { pointerId: 1, clientX: x, clientY: y, button: 0 }),
    );
  at("pointerdown", from);
  for (const step of steps) at("pointermove", step);
  at("pointerup", steps[steps.length - 1] ?? from);
}

test("several moves within one frame fire view-change once", async () => {
  const el = await ready();
  const changes = listen("view-change");
  drag(
    el,
    [3, 3],
    [
      [20, 10],
      [40, 20],
      [60, 30],
    ],
  );
  await nextFrame();
  expect(changes).toHaveLength(1);
  expect(changes[0]!.detail.view).toEqual(el.getViewState());
});

test("the controls are shown only for a ready map and can be hidden", async () => {
  const empty = make();
  const controlsOf = (el: PplotMapElement) =>
    el.shadowRoot!.querySelector<HTMLElement>("[part=controls]")!;
  expect(controlsOf(empty).hidden).toBe(true);
  const el = await ready();
  expect(controlsOf(el).hidden).toBe(false);
  const names = [...controlsOf(el).querySelectorAll("button")].map((b) =>
    b.getAttribute("aria-label"),
  );
  expect(names).toEqual([
    "Zoom in",
    "Zoom out",
    "Go up one level",
    "Show the whole map",
    "Map key and filters",
    "Outline of the whole map",
    "Keys",
  ]);
});

test("the control buttons move the view and fire view-change", async () => {
  const el = await ready();
  const changes = listen("view-change");
  const overview = el.getViewState()!;
  const buttons = [...el.shadowRoot!.querySelectorAll<HTMLButtonElement>("[part=controls] button")];
  buttons[0]!.click(); // zoom in
  await nextFrame();
  expect(el.getViewState()!.w).toBeLessThan(overview.w);
  buttons[3]!.click(); // whole map
  await nextFrame();
  expect(el.getViewState()!.w).toBeCloseTo(overview.w, 9);
  expect(changes.length).toBe(2);
});

// ---- Lifecycle details -------------------------------------------------------

test("a src changed while the element is detached is loaded on return", async () => {
  const requested: string[] = [];
  globalThis.fetch = ((url: string) => {
    requested.push(url);
    return Promise.resolve(Response.json({ version: 1, nodes: [n(url.replace(".json", ""))] }));
  }) as unknown as typeof fetch;
  const el = make();
  el.src = "one.json";
  await settle();
  el.remove();
  el.src = "two.json";
  document.body.appendChild(el);
  await settle();
  expect(requested).toEqual(["one.json", "two.json"]);
  expect(el.data!.nodes[0]!.id).toBe("two");
});

test("a load interrupted by removal starts again on return, and a finished one does not", async () => {
  const pending: Array<(r: Response) => void> = [];
  globalThis.fetch = (() =>
    new Promise<Response>((resolve) => pending.push(resolve))) as unknown as typeof fetch;
  const el = make();
  el.src = "slow.json";
  el.remove();
  document.body.appendChild(el);
  expect(pending).toHaveLength(2);
  pending[1]!(Response.json({ version: 1, nodes: [n("x")] }));
  await settle();
  el.remove();
  document.body.appendChild(el);
  expect(pending).toHaveLength(2);
  expect(el.status).toBe("ready");
});

test("the old map is dropped while a new src loads", async () => {
  globalThis.fetch = (() => new Promise<Response>(() => {})) as unknown as typeof fetch;
  const el = await ready();
  el.src = "next.json";
  expect(el.status).toBe("loading");
  expect(el.data).toBeNull();
});

test("hiding and showing the element keeps the view", async () => {
  const el = await ready();
  await el.flyTo("a/b");
  const before = el.getViewState()!;
  triggerResize(el, 0, 0);
  triggerResize(el, 1000, 600);
  const after = el.getViewState()!;
  expect(after.node).toBe(before.node);
  expect(after.x).toBeCloseTo(before.x, 9);
  expect(after.w).toBeCloseTo(before.w, 9);
});

// ---- Detail panel ---------------------------------------------------------------

const panelOf = (el: PplotMapElement) => el.shadowRoot!.querySelector<HTMLElement>("[part=panel]")!;

test("the panel shows the selected node and its links, and hides without a selection", async () => {
  const map = shopMap();
  map.nodes[3] = n("a/c", {
    label: "Checkout",
    kind: "service",
    summary: "Takes payments.",
    doc: "Line one\nLine two",
    url: "https://example.com/docs",
  });
  map.links = [
    { from: "a/b/d", to: "a/c", kind: "calls", label: "POST /pay" },
    { from: "a/c", to: "e" },
  ];
  const el = await ready(map);
  expect(panelOf(el).hidden).toBe(true);
  el.select("a/c");
  const panel = panelOf(el);
  expect(panel.hidden).toBe(false);
  expect(panel.querySelector("h2")!.textContent).toBe("Checkout");
  expect(panel.querySelector(".kind")!.textContent).toBe("service · a/c");
  expect(panel.querySelector("p")!.textContent).toBe("Takes payments.");
  expect(panel.querySelector("pre")!.textContent).toBe("Line one\nLine two");
  expect(panel.querySelector("a")!.getAttribute("href")).toBe("https://example.com/docs");
  expect(panel.querySelector("a")!.rel).toBe("noopener noreferrer");
  expect([...panel.querySelectorAll("h3")].map((h) => h.textContent)).toEqual([
    "Goes to (1)",
    "Comes from (1)",
  ]);
  expect([...panel.querySelectorAll("li")].map((li) => li.textContent)).toEqual([
    "e",
    "d (calls: POST /pay)",
  ]);
  el.select(null);
  expect(panelOf(el).hidden).toBe(true);
});

test("the panels of a copy and its original lead to each other by id", async () => {
  const map = shopMap();
  map.nodes.push(n("f", { label: "Checkout", instanceOf: "a/c" }), n("g", { instanceOf: "a/c" }));
  map.links = [];
  const el = await ready(map);
  const lists = () =>
    [...panelOf(el).querySelectorAll("h3")].map((h) => [
      h.textContent,
      [...h.nextElementSibling!.querySelectorAll("li")].map((li) => li.textContent),
    ]);
  el.select("a/c");
  expect(lists()).toEqual([["Runs as (2)", ["f", "g"]]]);
  el.select("f");
  expect(lists()).toEqual([["Instance of (1)", ["a/c"]]]);
});

test("a container's panel lists the links of what is inside it, but not its internal links", async () => {
  const el = await ready();
  el.select("a");
  // a/b/d -> a/c is inside "a"; a/c -> e leaves it.
  expect([...panelOf(el).querySelectorAll("li")].map((li) => li.textContent)).toEqual(["e"]);
});

test("choosing a link in the panel selects that node and fires node-select", async () => {
  const el = await ready();
  const selections = listen("node-select");
  el.select("a/c");
  panelOf(el).querySelector<HTMLButtonElement>("li button")!.click();
  expect(el.selected).toBe("e");
  expect(selections.map((s) => s.detail.id)).toEqual(["e"]);
  expect(panelOf(el).querySelector("h2")!.textContent).toBe("e");
});

test("text from the map never becomes markup in the panel, and unsafe links are dropped", async () => {
  const map = shopMap();
  map.nodes[4] = n("e", {
    label: "<img src=x onerror=alert(1)>",
    summary: "<b>bold</b>",
    doc: "<script>1</script>",
    url: "javascript:alert(1)",
  });
  const el = await ready(map);
  el.select("e");
  const panel = panelOf(el);
  expect(panel.querySelector("img, b, script")).toBeNull();
  expect(panel.querySelector("h2")!.textContent).toBe("<img src=x onerror=alert(1)>");
  expect(panel.querySelector("a")).toBeNull();
});

test.each([
  ["https://example.com/a", true],
  ["http://example.com", true],
  ["docs/page.html", true],
  ["//example.com/x", true],
  ["javascript:alert(1)", false],
  ["JaVaScRiPt:alert(1)", false],
  ["java\nscript:alert(1)", false],
  [" javascript:alert(1)", false],
  ["file:///etc/passwd", false],
  ["data:text/html,<script>1</script>", false],
  ["  ", false],
  [42, false],
])("safeHref(%p) is accepted: %p", (url, accepted) => {
  expect(safeHref(url) !== null).toBe(accepted);
});

// ---- Hardening ---------------------------------------------------------------

test.each([
  ["a width far below the zoom limit", { node: null, x: 0, y: 0, w: 1e-320 }],
  ["a width that makes the map astronomically large", { node: null, x: 0.5, y: 0.5, w: 1e-12 }],
  ["a width that makes the map vanish", { node: null, x: 0.5, y: 0.5, w: 1e300 }],
])("a view with %s falls back to the whole map", async (_name, state) => {
  const el = await ready();
  const overview = el.getViewState()!;
  el.setViewState(state);
  const view = el.getViewState()!;
  expect([view.x, view.y, view.w].every(Number.isFinite)).toBe(true);
  expect(view.w).toBeCloseTo(overview.w, 6);
});

test("a view whose centre is far outside the map is pulled back into view", async () => {
  const el = await ready();
  el.setViewState({ node: null, x: 1e300, y: -1e300, w: 1 });
  const view = el.getViewState()!;
  expect([view.x, view.y, view.w].every(Number.isFinite)).toBe(true);
  expect(Math.abs(view.x)).toBeLessThan(2);
  expect(Math.abs(view.y)).toBeLessThan(2);
});

test("up from a node without children goes to its container, not to the whole map", async () => {
  const el = await ready();
  const overview = el.getViewState()!;
  await el.flyTo("a/b/d");
  await el.zoomBy(3); // limited by the zoom limit; the node now fills the view and is the anchor
  expect(el.getViewState()!.node).toBe("a/b/d");
  await el.up();
  // The view is now the same as after flying to "a/b", the container around the node.
  const reference = await ready();
  await reference.flyTo("a/b");
  const [view, expected] = [el.getViewState()!, reference.getViewState()!];
  expect(view.node).toBe(expected.node);
  expect(view.x).toBeCloseTo(expected.x, 6);
  expect(view.w).toBeCloseTo(expected.w, 6);
  expect(view).not.toEqual(overview);
});

test("a flight on a detached element settles at once", async () => {
  const el = await ready();
  el.removeAttribute("no-animation");
  el.remove();
  let settled = false;
  void el.flyTo("a/b").then(() => {
    settled = true;
  });
  await settle();
  expect(settled).toBe(true);
});

test("a flight settles when the map is replaced or fails to load", async () => {
  globalThis.fetch = (() =>
    Promise.resolve(new Response("no", { status: 404 }))) as unknown as typeof fetch;
  const el = await ready();
  el.removeAttribute("no-animation");
  let settled = 0;
  void el.flyTo("a/b").then(() => settled++);
  el.src = "missing.json";
  await settle();
  expect(settled).toBe(1);
  expect(el.status).toBe("error");
});

test("input interrupts a flight before it arrives", async () => {
  const el = await ready();
  el.removeAttribute("no-animation");
  const overview = el.getViewState();
  const flight = el.flyTo("a/b/d");
  // A press ends the flight at once, before the first animated frame.
  canvasOf(el).dispatchEvent(
    new PointerEvent("pointerdown", { pointerId: 1, clientX: 5, clientY: 5, button: 0 }),
  );
  canvasOf(el).dispatchEvent(
    new PointerEvent("pointerup", { pointerId: 1, clientX: 5, clientY: 5, button: 0 }),
  );
  await flight;
  expect(el.getViewState()).toEqual(overview);
});

test("a host call during a reader's flight fires no view-change", async () => {
  const el = await ready();
  el.removeAttribute("no-animation");
  const changes = listen("view-change");
  const [x, y] = centreOf("e");
  canvasOf(el).dispatchEvent(
    new MouseEvent("dblclick", { clientX: x, clientY: y, cancelable: true }),
  );
  await el.fit(); // the page takes over before the flight arrives
  await nextFrame();
  expect(changes).toHaveLength(0);
});

test("a drag that the pan limit cancels completely fires no view-change", async () => {
  const el = await ready();
  drag(el, [3, 3], [[100_000, 3]]); // as far right as the limit allows
  await nextFrame();
  const changes = listen("view-change");
  drag(el, [3, 3], [[50_000, 3]]); // already at the limit: nothing moves
  await nextFrame();
  expect(changes).toHaveLength(0);
});

test("loading another map clears the selection and the panel", async () => {
  globalThis.fetch = (() => new Promise<Response>(() => {})) as unknown as typeof fetch;
  const el = await ready();
  el.select("a/c");
  el.src = "next.json";
  expect(el.selected).toBeNull();
  expect(el.shadowRoot!.querySelector<HTMLElement>("[part=panel]")!.hidden).toBe(true);
});

// ---- Arrows -------------------------------------------------------------------

/** The shop map with data on its links. At the overview, "a/c -> e" is drawn from "a/c". */
function linkedMap(): CompiledMap {
  const map = shopMap();
  map.links = [
    {
      from: "a/c",
      to: "e",
      kind: "calls",
      label: "GET /e",
      description: "Reads e.",
      meta: { retries: 3 },
    },
  ];
  return map;
}

/** A point on the only arrow of `linkedMap`, found from the shapes the element drew. */
async function arrowPoint(el: PplotMapElement): Promise<[number, number]> {
  await nextFrame();
  const moves = contextOf(el).calls.filter((c) => c.op === "bezierCurveTo");
  const last = moves[moves.length - 1]!.args as number[];
  // bezierCurveTo(cx, cy, cx, cy, x1, y1): the control point lies close to the curve's middle.
  return [last[0]!, last[1]!];
}

test("clicking an arrow selects it, fires link-select with its links, and shows them in the panel", async () => {
  const el = await ready(linkedMap());
  const selections = listen("link-select");
  const nodeSelections = listen("node-select");
  const [x, y] = await arrowPoint(el);
  click(el, x, y);
  expect(selections).toHaveLength(1);
  const detail = selections[0]!.detail;
  expect(detail.to).toBe("e");
  expect(detail.links).toEqual(linkedMap().links);
  expect(nodeSelections).toHaveLength(0);
  expect(el.selected).toBeNull();
  const panel = el.shadowRoot!.querySelector<HTMLElement>("[part=panel]")!;
  expect(panel.hidden).toBe(false);
  expect(panel.querySelector("h2")!.textContent).toContain("→ e");
  expect(panel.textContent).toContain("calls: GET /e");
  expect(panel.textContent).toContain("Reads e.");
  expect(panel.textContent).toContain("retries: 3");
  click(el, x, y); // the same arrow again is not a change
  expect(selections).toHaveLength(1);
});

test("clicking a node after an arrow clears the arrow selection with an event", async () => {
  const el = await ready(linkedMap());
  const selections = listen("link-select");
  const [x, y] = await arrowPoint(el);
  click(el, x, y);
  click(el, ...centreOf("e"));
  expect(selections).toHaveLength(2);
  expect(selections[1]!.detail).toEqual({ from: null, to: null, links: [] });
  expect(el.selected).toBe("e");
});

test("a card in front of an arrow is chosen before the arrow", async () => {
  const el = await ready(linkedMap());
  const selections = listen("link-select");
  click(el, ...centreOf("e"));
  expect(selections).toHaveLength(0);
  expect(el.selected).toBe("e");
});

test("hovering an arrow shows the pointer cursor and redraws", async () => {
  const el = await ready(linkedMap());
  const [x, y] = await arrowPoint(el);
  const before = contextOf(el).calls.length;
  canvasOf(el).dispatchEvent(
    new PointerEvent("pointermove", { pointerId: 1, clientX: x, clientY: y }),
  );
  expect(canvasOf(el).classList.contains("over-node")).toBe(true);
  await nextFrame();
  expect(contextOf(el).calls.length).toBeGreaterThan(before);
  canvasOf(el).dispatchEvent(new PointerEvent("pointerleave", { pointerId: 1 }));
  expect(canvasOf(el).classList.contains("over-node")).toBe(false);
});

test("the ends listed in an arrow's panel select their node", async () => {
  const el = await ready(linkedMap());
  const [x, y] = await arrowPoint(el);
  click(el, x, y);
  const nodeSelections = listen("node-select");
  const buttons = [...el.shadowRoot!.querySelectorAll<HTMLButtonElement>("[part=panel] li button")];
  buttons.find((b) => b.textContent === "To: e")!.click();
  expect(el.selected).toBe("e");
  expect(nodeSelections.map((s) => s.detail.id)).toEqual(["e"]);
});

// ---- Link data and off-screen ends -------------------------------------------------

test("the arrow panel shows protocol, comments and the example payload as formatted text", async () => {
  const map = linkedMap();
  map.links![0]!.protocol = "HTTP";
  map.links![0]!.payload = { orderId: "o-1", items: [{ sku: "<b>x</b>", quantity: 2 }] };
  const el = await ready(map);
  click(el, ...(await arrowPoint(el)));
  const panel = el.shadowRoot!.querySelector<HTMLElement>("[part=panel]")!;
  expect(panel.textContent).toContain("Protocol: HTTP");
  expect(panel.textContent).toContain("Reads e.");
  const code = panel.querySelector("pre.code")!;
  expect(code.textContent).toBe(JSON.stringify(map.links![0]!.payload, null, 2));
  expect(panel.querySelector("b")).toBeNull(); // payload text never becomes markup
});

test.each([
  ["an object", { a: 1 }, '{\n  "a": 1\n}'],
  ["JSON text", '{"a":[1,2]}', '{\n  "a": [\n    1,\n    2\n  ]\n}'],
  ["plain text", "GET /orders/{id}", "GET /orders/{id}"],
  ["a number", 42, "42"],
])("a payload given as %s is formatted", (_name, payload, expected) => {
  expect(formatPayload(payload)).toBe(expected);
});

test("a very long payload is cut, and a payload that refers to itself does not throw", () => {
  expect(formatPayload("x".repeat(10_000)).length).toBeLessThan(4100);
  const loop: Record<string, unknown> = {};
  loop.self = loop;
  expect(typeof formatPayload(loop)).toBe("string");
});

test("an arrow to something off screen gets a label at the edge, and a click on it flies there", async () => {
  const el = await ready(linkedMap());
  await el.flyTo("a/c"); // "e" is now off screen; the link a/c -> e leaves the view
  await nextFrame();
  const labels = contextOf(el)
    .calls.filter((c) => c.op === "fillText")
    .map((c) => String(c.args[0]));
  expect(labels).toContain("→ e");
  // Find the label's position from the last text drawn with that content.
  const call = [...contextOf(el).calls]
    .reverse()
    .find((c) => c.op === "fillText" && c.args[0] === "→ e")!;
  const changes = listen("view-change");
  click(el, call.args[1] as number, call.args[2] as number);
  await nextFrame();
  expect(changes).toHaveLength(1);
  // The view moved from "a/c" to "e".
  const reference = await ready(linkedMap());
  await reference.flyTo("e");
  expect(el.getViewState()!.x).toBeCloseTo(reference.getViewState()!.x, 6);
  expect(el.selected).toBeNull(); // the click went to the label, not to what is under it
});

test("an edge label slides along the edge out from under a control", async () => {
  const el = await ready(linkedMap());
  await el.flyTo("a/c");
  await nextFrame();
  const lastLabel = () => {
    const call = [...contextOf(el).calls]
      .reverse()
      .find((c) => c.op === "fillText" && c.args[0] === "→ e")!;
    return { x: call.args[1] as number, y: call.args[2] as number };
  };
  const before = lastLabel();
  // A control now covers the place of the label. The simulated DOM has no layout, so the
  // box of the buttons is given by hand.
  const cover = { left: before.x - 60, top: before.y - 30, width: 120, height: 60 };
  const buttons = el.shadowRoot!.querySelector<HTMLElement>("[part=controls]")!;
  buttons.getBoundingClientRect = () =>
    ({
      ...cover,
      x: cover.left,
      y: cover.top,
      right: cover.left + cover.width,
      bottom: cover.top + cover.height,
    }) as DOMRect;
  el.refreshTheme(); // draws a new frame
  await nextFrame();
  const after = lastLabel();
  const isInside =
    after.x > cover.left &&
    after.x < cover.left + cover.width &&
    after.y > cover.top &&
    after.y < cover.top + cover.height;
  expect(isInside).toBe(false);
  // It moved along its edge only: one of its coordinates is unchanged.
  expect(after.x === before.x || after.y === before.y).toBe(true);
});

// ---- Keyboard and screen readers ---------------------------------------------------

const treeOf = (el: PplotMapElement) => el.shadowRoot!.querySelector<HTMLElement>("[role=tree]")!;
const itemsOf = (el: PplotMapElement) => [
  ...treeOf(el).querySelectorAll<HTMLElement>("[role=treeitem]"),
];
const focusedItem = (el: PplotMapElement) => el.shadowRoot!.activeElement as HTMLElement | null;

/** Presses a key on whatever has the focus inside the map. */
function press(el: PplotMapElement, key: string, init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  (focusedItem(el) ?? treeOf(el)).dispatchEvent(event);
  return event;
}

test("the map has a labelled tree that takes the keyboard focus before the buttons", async () => {
  const el = await ready();
  const tree = treeOf(el);
  expect(tree.getAttribute("aria-label")).toBe("Map items");
  expect(tree.tabIndex).toBe(0);
  const order = [...el.shadowRoot!.querySelectorAll("[role=tree], canvas, [part=controls]")];
  expect(order[0]).toBe(tree);
  expect(el.shadowRoot!.querySelector("[aria-live=polite]")).not.toBeNull();
});

test("focusing the tree puts the cursor on the first item and describes its level", async () => {
  const el = await ready();
  treeOf(el).focus();
  const items = itemsOf(el);
  expect(items.map((item) => item.textContent)).toEqual(["a, group, 2 items inside", "e, note"]);
  expect(items.map((item) => item.tabIndex)).toEqual([0, -1]);
  expect(items[0]!.getAttribute("aria-level")).toBe("1");
  expect(items[0]!.getAttribute("aria-setsize")).toBe("2");
  expect(items[1]!.getAttribute("aria-posinset")).toBe("2");
  expect(items[0]!.getAttribute("aria-expanded")).toBe("false");
  expect(items[1]!.hasAttribute("aria-expanded")).toBe(false);
  expect(focusedItem(el)).toBe(items[0]!);
});

test("the arrow keys move the cursor through the levels, and the view follows", async () => {
  const el = await ready();
  const changes = listen("view-change");
  treeOf(el).focus();
  expect(press(el, "ArrowDown").defaultPrevented).toBe(true);
  expect(focusedItem(el)!.textContent).toBe("e, note");
  press(el, "ArrowUp");
  press(el, "ArrowRight"); // into "a"
  expect(itemsOf(el).map((item) => item.textContent)).toEqual([
    "b, group, 1 item inside",
    "c, note",
  ]);
  expect(focusedItem(el)!.getAttribute("aria-level")).toBe("2");
  await nextFrame();
  expect(el.getViewState()!.w).toBeLessThan(1); // the view now shows "a", not the whole map
  expect(changes.length).toBeGreaterThan(0);
  press(el, "ArrowLeft"); // back out
  expect(focusedItem(el)!.textContent).toBe("a, group, 2 items inside");
});

test("enter selects the item under the cursor, announces it, and escape clears it", async () => {
  const el = await ready();
  const selections = listen("node-select");
  treeOf(el).focus();
  press(el, "ArrowDown");
  press(el, "Enter");
  expect(el.selected).toBe("e");
  expect(selections.map((s) => s.detail.id)).toEqual(["e"]);
  expect(focusedItem(el)!.getAttribute("aria-selected")).toBe("true");
  expect(focusedItem(el)!.textContent).toBe("e, note"); // selecting keeps the focus in place
  const live = el.shadowRoot!.querySelector("[aria-live=polite]")!;
  expect(live.textContent).toBe("e selected. Details are in the panel.");
  press(el, "Escape");
  expect(el.selected).toBeNull();
  expect(live.textContent).toBe("Selection cleared.");
  expect(selections.map((s) => s.detail.id)).toEqual(["e", null]);
});

test("the focus ring is drawn only while the keyboard focus is in the map", async () => {
  const el = await ready();
  const dashes = () =>
    contextOf(el).calls.filter((c) => c.op === "setLineDash" && (c.args[0] as number[]).length > 0)
      .length;
  await nextFrame();
  expect(dashes()).toBe(0);
  treeOf(el).focus();
  await nextFrame();
  const withFocus = dashes();
  expect(withFocus).toBeGreaterThan(0);
  focusedItem(el)!.blur();
  await nextFrame();
  await nextFrame();
  expect(dashes()).toBe(withFocus); // no new ring after the focus left
});

test("keys with a modifier, and keys that mean nothing, are left to the page", async () => {
  const el = await ready();
  treeOf(el).focus();
  expect(press(el, "ArrowDown", { ctrlKey: true }).defaultPrevented).toBe(false);
  expect(press(el, "z").defaultPrevented).toBe(false);
  expect(press(el, "Tab").defaultPrevented).toBe(false);
  expect(focusedItem(el)!.textContent).toBe("a, group, 2 items inside");
});

test("a click moves the keyboard cursor, so keys continue from the clicked item", async () => {
  const el = await ready();
  click(el, ...centreOf("e"));
  treeOf(el).focus();
  expect(focusedItem(el)!.textContent).toBe("e, note");
  expect(focusedItem(el)!.getAttribute("aria-selected")).toBe("true");
});

test("zero and plus work from the keyboard, and a new map resets the tree", async () => {
  const el = await ready();
  const overview = el.getViewState()!;
  treeOf(el).focus();
  press(el, "+");
  await nextFrame();
  expect(el.getViewState()!.w).toBeLessThan(overview.w);
  press(el, "0");
  await nextFrame();
  expect(el.getViewState()!.w).toBeCloseTo(overview.w, 6);
  el.data = { version: 1, nodes: [n("solo")] } as CompiledMap;
  expect(itemsOf(el)).toHaveLength(0);
  expect(treeOf(el).tabIndex).toBe(0);
});

test("summaries and labels from the map are read as text, never as markup", async () => {
  const map = shopMap();
  map.nodes[4] = n("e", { label: "<i>E</i>", summary: "Does <b>things</b>." });
  const el = await ready(map);
  treeOf(el).focus();
  expect(itemsOf(el)[1]!.textContent).toBe("<i>E</i>, note, Does <b>things</b>.");
  expect(treeOf(el).querySelector("i, b")).toBeNull();
});

test("the keyboard keeps working when the browser reports a lost focus during a move", async () => {
  // A real browser fires focusout when the focused item is removed from the page, which
  // happens every time the hidden tree is rebuilt. The simulated DOM does not, so it is
  // sent by hand here, at the moment the old item disappears.
  const el = await ready();
  treeOf(el).focus();
  const tree = treeOf(el);
  const observer = new MutationObserver(() => {});
  observer.observe(tree, { childList: true });
  const original = tree.replaceChildren.bind(tree);
  tree.replaceChildren = (...nodes: (Node | string)[]) => {
    original(...nodes);
    tree.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: null }));
  };
  press(el, "ArrowRight");
  press(el, "ArrowDown");
  observer.disconnect();
  expect(focusedItem(el)!.textContent).toBe("c, note");
  press(el, "Enter");
  expect(el.selected).toBe("a/c");
});

// ---- Tooltip and arrow captions -----------------------------------------------------

const tooltipOf = (el: PplotMapElement) =>
  el.shadowRoot!.querySelector<HTMLElement>("[part=tooltip]")!;

test("pointing at a card shows a tooltip with its kind, name and relations, and leaving hides it", async () => {
  const map = shopMap();
  map.nodes[4] = n("e", {
    label: "<b>E</b>",
    kind: "service",
    subtitle: "Go",
    tags: ["core", "public"],
  });
  map.links = [
    { from: "a/c", to: "e", kind: "calls" },
    { from: "a/b/d", to: "e", kind: "calls" },
    { from: "e", to: "a/c", kind: "reads" },
  ];
  const el = await ready(map);
  const tip = tooltipOf(el);
  expect(tip.hidden).toBe(true);
  const [x, y] = centreOf("e");
  canvasOf(el).dispatchEvent(
    new PointerEvent("pointermove", { pointerId: 1, clientX: x, clientY: y }),
  );
  expect(tip.hidden).toBe(false);
  expect([...tip.children].map((c) => c.textContent)).toEqual([
    "service",
    "<b>E</b>",
    "Go",
    "core · public",
    "→ reads 1",
    "← calls 2",
  ]);
  expect(tip.querySelector("b")).toBeNull();
  expect(tip.getAttribute("aria-hidden")).toBe("true");
  canvasOf(el).dispatchEvent(new PointerEvent("pointerleave", { pointerId: 1 }));
  expect(tip.hidden).toBe(true);
});

test("pointing at an arrow shows what it stands for", async () => {
  const el = await ready(linkedMap());
  const [x, y] = await arrowPoint(el);
  canvasOf(el).dispatchEvent(
    new PointerEvent("pointermove", { pointerId: 1, clientX: x, clientY: y }),
  );
  const lines = [...tooltipOf(el).children].map((c) => c.textContent);
  expect(lines[0]).toBe("link");
  expect(lines[1]).toContain("→ e");
  expect(lines[2]).toBe("calls 1");
});

test("an arrow's pill names the kind and the number of links when there is room", async () => {
  const map = shopMap();
  map.links = [
    { from: "a/b", to: "e", kind: "calls" },
    { from: "a/c", to: "e", kind: "calls" },
  ];
  const pills = (el: PplotMapElement) =>
    contextOf(el)
      .calls.filter((c) => c.op === "fillText")
      .map((c) => String(c.args[0]));
  // In a large view the arrow between the two closed cards is long enough for the full pill.
  const large = await ready(map);
  triggerResize(large, 3000, 1800);
  await large.fit();
  await large.zoomBy(0.5); // "a" closes, so both links merge into one arrow from "a" to "e"
  await nextFrame();
  expect(pills(large)).toContain("calls 2");
  // In a small view the same arrow is too short for the full text. The text is never
  // squeezed: the pill shows less, or is left out.
  const small = await ready(map);
  await small.zoomBy(0.5);
  await nextFrame();
  expect(pills(small)).not.toContain("calls 2");
});

test("only the strongest arrows are drawn until an item is in focus, and the map says so", async () => {
  // One hub linked to sixty leaves: sixty arrows at the overview.
  const nodes = [n("hub"), ...Array.from({ length: 60 }, (_, i) => n(`leaf${i}`))];
  const links = Array.from({ length: 60 }, (_, i) => ({
    from: "hub",
    to: `leaf${i}`,
    weight: i + 1,
  }));
  const el = await ready({ version: 1, nodes, links });
  await nextFrame();
  const curves = () => contextOf(el).calls.filter((c) => c.op === "bezierCurveTo").length;
  const notes = () =>
    contextOf(el)
      .calls.filter((c) => c.op === "fillText")
      .map((c) => String(c.args[0]));
  const before = curves();
  expect(notes().some((t) => t.startsWith("Showing the strongest 40 of 60 links."))).toBe(true);
  el.select("hub");
  await nextFrame();
  expect(curves() - before).toBe(60); // with the hub in focus, all of its arrows are drawn
});

// ---- Settings --------------------------------------------------------------------

test("the map and the host page can change settings; the host page wins", async () => {
  const nodes = [n("hub"), ...Array.from({ length: 60 }, (_, i) => n(`leaf${i}`))];
  const links = Array.from({ length: 60 }, (_, i) => ({ from: "hub", to: `leaf${i}` }));
  const el = await ready({ version: 1, nodes, links, config: { arrows: { maxQuiet: 10 } } });
  const curves = () => curveCount(el);
  expect(el.getConfig().arrows.maxQuiet).toBe(10);
  expect(await curves()).toBe(10);
  el.config = { arrows: { maxQuiet: 25 } };
  expect(el.getConfig().arrows.maxQuiet).toBe(25);
  expect(await curves()).toBe(25);
  el.config = null;
  expect(await curves()).toBe(10);
});

test("layout settings of the host page replace a layout stored in the map", async () => {
  const map: CompiledMap = {
    version: 1,
    nodes: [n("box"), n("box/a"), n("box/b"), n("box/c"), n("box/d")],
  };
  const el = await ready(map);
  const before = el.getViewState();
  el.config = { layout: { gridGap: 1.8 } };
  await nextFrame();
  expect(el.status).toBe("ready");
  // The reader keeps the same view while the cards inside are arranged anew.
  expect(el.getViewState()).toEqual(before);
});

// ---- Legend and filters ----------------------------------------------------------

/** A map with two link kinds, a link without a kind, and tags. */
function filterMap(): CompiledMap {
  return {
    version: 1,
    nodes: [
      n("a", { tags: ["core"] }),
      n("b", { tags: ["core", "edge"] }),
      n("c"),
      n("d", { kind: "service" }),
    ],
    links: [
      { from: "a", to: "b", kind: "calls" },
      { from: "b", to: "c", kind: "calls" },
      { from: "c", to: "d", kind: "reads" },
      { from: "d", to: "a" },
    ],
  };
}

const legendOf = (el: PplotMapElement) =>
  el.shadowRoot!.querySelector<HTMLElement>("[part=legend]")!;
const chipsOf = (el: PplotMapElement) => [
  ...legendOf(el).querySelectorAll<HTMLButtonElement>("button.chip"),
];
const chip = (el: PplotMapElement, text: string) =>
  chipsOf(el).find((c) => c.textContent!.startsWith(text))!;
const openLegend = (el: PplotMapElement) =>
  el
    .shadowRoot!.querySelector<HTMLButtonElement>(
      '[part=controls] button[aria-label="Map key and filters"]',
    )!
    .click();
const curveCount = async (el: PplotMapElement) => {
  const before = contextOf(el).calls.filter((c) => c.op === "bezierCurveTo").length;
  await el.zoomBy(1.0001); // any change redraws
  await nextFrame();
  return contextOf(el).calls.filter((c) => c.op === "bezierCurveTo").length - before;
};

test("the legend lists link kinds and tags with counts, and a key of the kinds in use", async () => {
  const el = await ready(filterMap());
  expect(legendOf(el).hidden).toBe(true);
  openLegend(el);
  expect(legendOf(el).hidden).toBe(false);
  expect([...legendOf(el).querySelectorAll("h3")].map((h) => h.textContent)).toEqual([
    "Links",
    "Tags",
    "Kinds",
  ]);
  expect(chipsOf(el).map((c) => c.textContent)).toEqual([
    "calls2",
    "other1",
    "reads1",
    "core2",
    "edge1",
  ]);
  expect(chipsOf(el).map((c) => c.getAttribute("aria-pressed"))).toEqual([
    "true",
    "true",
    "true",
    "false",
    "false",
  ]);
  expect([...legendOf(el).querySelectorAll(".key > div")].map((d) => d.textContent)).toEqual([
    "▬note",
    "■service",
  ]);
  openLegend(el);
  expect(legendOf(el).hidden).toBe(true);
});

test("switching a link kind off removes its arrows and fires filter-change and view-change", async () => {
  const el = await ready(filterMap());
  const filterEvents = listen("filter-change");
  const viewEvents = listen("view-change");
  expect(await curveCount(el)).toBe(4);
  openLegend(el);
  chip(el, "calls").click();
  expect(chip(el, "calls").getAttribute("aria-pressed")).toBe("false");
  expect(await curveCount(el)).toBe(2);
  expect(filterEvents.map((e) => e.detail)).toEqual([
    { hiddenKinds: ["calls"], tags: [], conditions: [], arrows: "all", rules: [] },
  ]);
  expect(viewEvents.length).toBeGreaterThan(0);
  expect(el.getViewState()!.hiddenKinds).toEqual(["calls"]);
  chip(el, "other").click(); // links without a kind
  expect(await curveCount(el)).toBe(1);
  chip(el, "Show everything").click();
  expect(el.getFilters()).toEqual({
    hiddenKinds: [],
    tags: [],
    conditions: [],
    arrows: "all",
    rules: [],
  });
  expect(await curveCount(el)).toBe(4);
});

test("a tag in focus dims the cards without it, and pressing it again clears it", async () => {
  const el = await ready(filterMap());
  const dimmed = async () => {
    const before = contextOf(el).calls.length;
    await el.zoomBy(1.0001);
    await nextFrame();
    return contextOf(el)
      .calls.slice(before)
      .some((c) => c.op === "set globalAlpha" && c.args[0] === 0.35);
  };
  expect(await dimmed()).toBe(false);
  openLegend(el);
  chip(el, "edge").click();
  expect(chip(el, "edge").getAttribute("aria-pressed")).toBe("true");
  expect(el.getFilters().tags).toEqual(["edge"]);
  expect(await dimmed()).toBe(true);
  chip(el, "edge").click();
  expect(el.getFilters().tags).toEqual([]);
  expect(await dimmed()).toBe(false);
});

test("setFilters ignores unknown kinds and tags and fires no event", async () => {
  const el = await ready(filterMap());
  const events = listen("filter-change");
  el.setFilters({ hiddenKinds: ["calls", "nope", ""], tags: ["nope"] });
  expect(el.getFilters()).toEqual({
    hiddenKinds: ["", "calls"],
    tags: [],
    conditions: [],
    arrows: "all",
    rules: [],
  });
  el.setFilters({ tags: ["core"] });
  expect(el.getFilters()).toEqual({
    hiddenKinds: ["", "calls"],
    tags: ["core"],
    conditions: [],
    arrows: "all",
    rules: [],
  });
  expect(events).toHaveLength(0);
});

test("filters are part of a saved view and are reset by a new map", async () => {
  const source = await ready(filterMap());
  source.setFilters({ hiddenKinds: ["reads"], tags: ["core"] });
  const saved = JSON.parse(JSON.stringify(source.getViewState()));
  expect(saved.hiddenKinds).toEqual(["reads"]);
  expect(saved.tags).toEqual(["core"]);
  const el = await ready(filterMap());
  el.setViewState(saved);
  expect(el.getFilters()).toEqual({
    hiddenKinds: ["reads"],
    tags: ["core"],
    conditions: [],
    arrows: "all",
    rules: [],
  });
  el.data = shopMap();
  expect(el.getFilters()).toEqual({
    hiddenKinds: [],
    tags: [],
    conditions: [],
    arrows: "all",
    rules: [],
  });
  expect(legendOf(el).hidden).toBe(true);
});

test("tag and kind names from the map are shown as text in the legend", async () => {
  const map = filterMap();
  map.nodes[2] = n("c", { tags: ["<b>x<b>"] });
  map.links![2] = { from: "c", to: "d", kind: "<i>k</i>" };
  const el = await ready(map);
  openLegend(el);
  expect(legendOf(el).querySelector("b, i")).toBeNull();
  expect(chipsOf(el).some((c) => c.textContent === "<b>x<b>1")).toBe(true);
});

/** A small pipeline whose router writes to one of two stores, depending on a condition. */
function conditionMap(): CompiledMap {
  return {
    version: 1,
    perspectives: [{ id: "large", label: "Large orders", conditions: ["total > 1000"] }],
    nodes: [n("web"), n("router"), n("archive"), n("hot")],
    links: [
      { from: "web", to: "router", label: "order" },
      { from: "router", to: "archive", label: "writes", when: "total > 1000" },
      { from: "router", to: "hot", label: "writes", when: "otherwise" },
    ],
  };
}

test("conditions are listed in the map key, and picking one keeps its links bright", async () => {
  const el = await ready(conditionMap());
  openLegend(el);
  expect(legendOf(el).textContent).toContain("Conditions");
  const changes = listen("filter-change");
  chip(el, "total > 1000").click();
  expect(changes.map((e) => e.detail)).toEqual([
    { hiddenKinds: [], tags: [], conditions: ["total > 1000"], arrows: "all", rules: [] },
  ]);
  expect(el.getViewState()!.conditions).toEqual(["total > 1000"]);
  // The marked arrow shows its caption with the condition; the other one shows nothing.
  contextOf(el).calls.length = 0;
  await el.zoomBy(1.0001);
  await nextFrame();
  const texts = contextOf(el)
    .calls.filter((c) => c.op === "fillText")
    .map((c) => String(c.args[0]));
  // The caption is cut to its short arrow; its start shows the condition follows the label.
  expect(texts.some((t) => t.startsWith("writes ["))).toBe(true);
  expect(texts.some((t) => t.includes("otherwise"))).toBe(false);
  // A condition the map does not have is ignored.
  el.setFilters({ conditions: ["never"] });
  expect(el.getFilters().conditions).toEqual([]);
});

test("a saved view and a perspective carry the conditions in focus", async () => {
  const el = await ready(conditionMap());
  expect(await el.showPerspective("large")).toBe(true);
  expect(el.getFilters().conditions).toEqual(["total > 1000"]);
  const saved = el.getViewState()!;
  const other = await ready(conditionMap());
  other.setViewState(saved);
  expect(other.getFilters().conditions).toEqual(["total > 1000"]);
  other.setViewState({ ...saved, conditions: [] });
  expect(other.getFilters().conditions).toEqual([]);
});

/** A map with a tree of tags and a scenario whose links are numbered. */
function scenarioMap(): CompiledMap {
  return {
    version: 1,
    tags: [
      { id: "scenario", label: "Scenarios" },
      { id: "scenario/pay", label: "Customer pays", description: "From the page to the bank." },
    ],
    nodes: [
      n("web", { tags: ["team/front"] }),
      n("api", { tags: ["team/back"] }),
      n("bank", { tags: ["team/back"] }),
      n("mail"),
    ],
    links: [
      { from: "api", to: "bank", label: "charge", tags: ["scenario/pay"], step: 2 },
      { from: "web", to: "api", label: "POST /pay", tags: ["scenario/pay"], step: 1 },
      { from: "api", to: "mail", label: "receipt" },
      { from: "web", to: "bank" },
    ],
  };
}

test("tags are shown as a tree, and several can be in focus at once", async () => {
  const el = await ready(scenarioMap());
  openLegend(el);
  const tagChips = () => chipsOf(el).filter((c) => c.classList.contains("tag"));
  // Declared tags first, with their labels; then the tags that are only used.
  expect(tagChips().map((c) => c.textContent)).toEqual([
    "Scenarios2",
    "Customer pays2",
    "team3",
    "back2",
    "front1",
  ]);
  expect(chip(el, "Customer pays").title).toBe("From the page to the bank.");
  chip(el, "front").click();
  chip(el, "Scenarios").click();
  expect(el.getFilters().tags).toEqual(["scenario", "team/front"]);
  // A tag below a chosen tag is covered by it and has no own switch.
  expect(chip(el, "Customer pays").getAttribute("aria-pressed")).toBe("true");
  expect(chip(el, "Customer pays").disabled).toBe(true);
  chip(el, "Scenarios").click();
  expect(el.getFilters().tags).toEqual(["team/front"]);
  expect(chip(el, "Customer pays").disabled).toBe(false);
});

test("a scenario in focus highlights only its links and lists its steps in order", async () => {
  const el = await ready(scenarioMap());
  el.setFilters({ tags: ["scenario/pay"] });
  await nextFrame();
  openLegend(el);
  const steps = [...legendOf(el).querySelectorAll("ol.steps li")];
  expect(steps.map((li) => li.textContent)).toEqual(["POST /payweb → api", "chargeapi → bank"]);
  expect(steps.map((li) => (li as HTMLLIElement).value)).toEqual([1, 2]);
  // The arrows of the scenario are drawn in the accent colour and carry their step number.
  // The arrow from web to bank joins two nodes of the scenario but is not a step of it.
  contextOf(el).calls.length = 0;
  await el.zoomBy(1.0001);
  await nextFrame();
  const texts = contextOf(el)
    .calls.filter((c) => c.op === "fillText")
    .map((c) => String(c.args[0]));
  expect(texts.some((t) => t.startsWith("1. POST"))).toBe(true); // cut to the room on its arrow
  expect(texts).toContain("2. charge");
  expect(texts.some((t) => t.includes("receipt"))).toBe(false);
  // Without a scenario nothing is listed.
  el.setFilters({ tags: ["team/back"] });
  openLegend(el);
  openLegend(el);
  expect(legendOf(el).querySelector("ol.steps")).toBeNull();
});

const sequenceOf = (el: PplotMapElement) =>
  el.shadowRoot!.querySelector<HTMLElement>("[part=sequence]")!;
const participantsOf = (el: PplotMapElement) =>
  [...sequenceOf(el).querySelectorAll(".participant .name")].map((text) => text.textContent);

/** The scenario map with the calls inside a service, so that the level of detail matters. */
function deepScenarioMap(): CompiledMap {
  return {
    version: 1,
    tags: [{ id: "scenario/pay", label: "Customer pays" }],
    nodes: [n("web"), n("api"), n("api/Controller"), n("api/Service"), n("bank")],
    links: [
      {
        from: "web",
        to: "api/Controller",
        label: "POST /pay",
        returns: "<i>receipt</i>",
        tags: ["scenario/pay"],
        step: 1,
      },
      { from: "api/Controller", to: "api/Service", tags: ["scenario/pay"], step: 2 },
      {
        from: "api/Service",
        to: "bank",
        label: "<b>charge</b>",
        description: "Returns a code.",
        tags: ["scenario/pay"],
        step: 3,
      },
    ],
  };
}

test("a scenario is shown as a sequence, with its participants and numbered steps", async () => {
  const el = await ready(deepScenarioMap());
  expect(el.showSequence()).toBe(false); // no scenario is in focus yet
  expect(sequenceOf(el).hidden).toBe(true);
  el.setFilters({ tags: ["scenario/pay"] });
  expect(el.showSequence()).toBe(true);
  expect(el.sequenceOpen).toBe(true);
  expect(sequenceOf(el).querySelector("h2")!.textContent).toBe("Customer pays");
  // It opens at the overview level: the classes take part as their service.
  expect(participantsOf(el)).toEqual(["web", "api", "bank"]);
  const captions = [...sequenceOf(el).querySelectorAll(".step .caption")].map((t) => t.textContent);
  // The return of the first call comes last: "api" answers when its own calls are done.
  expect(captions).toEqual(["1. POST /pay", "2", "3. <b>charge</b>", "<i>receipt</i>"]);
  // Text from the map is never read as markup.
  expect(sequenceOf(el).querySelector("b, i")).toBeNull();
  const titles = [...sequenceOf(el).querySelectorAll(".step title")].map((t) => t.textContent);
  expect(titles[2]).toBe("api → bank: <b>charge</b>. Returns a code.");
  expect(titles[3]).toBe("api returns <i>receipt</i> to web.");
  const back = sequenceOf(el).querySelector(".step.return line")!;
  expect(Number(back.getAttribute("x1"))).toBeGreaterThan(Number(back.getAttribute("x2")));
  expect(back.getAttribute("marker-end")).toContain("open");
  expect(el.getViewState()!.sequence).toBe(true);
});

test("a busy participant has an activation bar, and arrows meet the bar at its side", async () => {
  const el = await ready(deepScenarioMap());
  el.setFilters({ tags: ["scenario/pay"] });
  el.showSequence();
  // Overview: web > api (returns), api > api (a loop), api > bank. Two bars: api, bank.
  const bars = [...sequenceOf(el).querySelectorAll<SVGRectElement>("rect.activation")];
  expect(bars).toHaveLength(2);
  const [api, bank] = bars.map((bar) => ({
    left: Number(bar.getAttribute("x")),
    right: Number(bar.getAttribute("x")) + Number(bar.getAttribute("width")),
    top: Number(bar.getAttribute("y")),
    bottom: Number(bar.getAttribute("y")) + Number(bar.getAttribute("height")),
  }));
  // The bar of api reaches from its call down to its return, past the call to bank.
  expect(api!.bottom).toBeGreaterThan(bank!.bottom);
  const call = sequenceOf(el).querySelector(".step line")!; // web > api
  expect(Number(call.getAttribute("x2"))).toBeCloseTo(api!.left - 1, 6);
  const back = sequenceOf(el).querySelector(".step.return line")!; // api returns to web
  expect(Number(back.getAttribute("x1"))).toBe(api!.left);
});

test("a block of the scenario is a frame with its kind and label, above its rows", async () => {
  const map = deepScenarioMap();
  map.tags![0]!.blocks = [
    { kind: "optional", label: "if <b>paid</b>", first: 3, last: 3 },
    { kind: "maybe" as never, first: 1, last: 1 }, // unknown: left out
  ];
  const el = await ready(map);
  el.setFilters({ tags: ["scenario/pay"] });
  el.showSequence();
  const frames = [...sequenceOf(el).querySelectorAll(".block")];
  expect(frames).toHaveLength(1);
  expect(frames[0]!.querySelector(".block-kind")!.textContent).toBe("optional");
  expect(frames[0]!.querySelector(".block-label")!.textContent).toBe("[if <b>paid</b>]");
  expect(sequenceOf(el).querySelector("b")).toBeNull(); // label text is never markup
  // The frame lies around the row of step 3, which moved down to make room for the name.
  const lines = [...sequenceOf(el).querySelectorAll(".step line")];
  const y = (line: Element) => Number(line.getAttribute("y1"));
  const box = frames[0]!.querySelector("rect")!;
  const top = Number(box.getAttribute("y"));
  const bottom = top + Number(box.getAttribute("height"));
  const third = lines.find((line) => line.parentElement!.textContent!.includes("charge"))!;
  expect(y(third)).toBeGreaterThan(top);
  expect(y(third)).toBeLessThan(bottom);
  expect(y(lines[0]!)).toBeLessThan(top); // step 1 stays above the frame
});

test("the sequence is exported as an SVG file with its colours, and downloaded from its bar", async () => {
  const el = await ready(deepScenarioMap());
  expect(el.exportSequence()).toBeNull(); // no scenario in focus
  el.setFilters({ tags: ["scenario/pay"] });
  const svg = el.exportSequence()!;
  expect(svg.startsWith("<svg")).toBe(true);
  expect(svg).toContain(LIGHT_THEME.accent); // colours are written in, not variables
  expect(svg).not.toContain("var(--");
  expect(svg).toContain("&lt;b&gt;charge&lt;/b&gt;"); // map text stays text
  expect(svg).toContain(">api<"); // the overview level, as the view opens
  // The button saves the same text under the scenario's name.
  el.showSequence();
  const saved: Array<{ name: string; blob: Blob }> = [];
  const realCreate = URL.createObjectURL;
  const realRevoke = URL.revokeObjectURL;
  const realClick = HTMLAnchorElement.prototype.click;
  let last: Blob | null = null;
  URL.createObjectURL = (blob: Blob) => {
    last = blob;
    return "blob:test";
  };
  URL.revokeObjectURL = () => {};
  HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
    saved.push({ name: this.download, blob: last! });
  };
  try {
    sequenceOf(el).querySelector<HTMLButtonElement>("button.download")!.click();
  } finally {
    URL.createObjectURL = realCreate;
    URL.revokeObjectURL = realRevoke;
    HTMLAnchorElement.prototype.click = realClick;
  }
  expect(saved.map((entry) => entry.name)).toEqual(["customer-pays.svg"]);
  expect(await saved[0]!.blob.text()).toBe(svg);
  expect(saved[0]!.blob.type).toBe("image/svg+xml");
});

test("the sequence can show more participants, and back down to the overview level", async () => {
  const el = await ready(deepScenarioMap());
  el.setFilters({ tags: ["scenario/pay"] });
  el.showSequence();
  const button = (name: string) =>
    sequenceOf(el).querySelector<HTMLButtonElement>(`button.${name}`)!;
  // At the overview, the call between the two classes is a call inside "api": a loop.
  expect(sequenceOf(el).querySelectorAll(".step path.arrow")).toHaveLength(1);
  expect(button("fewer").disabled).toBe(true);
  button("more").click();
  expect(participantsOf(el)).toEqual(["web", "Controller", "Service", "bank"]);
  expect(sequenceOf(el).querySelectorAll(".step path.arrow")).toHaveLength(0);
  // The two classes of "api" stand in a box with the name of their service.
  const groupsOf = () =>
    [...sequenceOf(el).querySelectorAll(".group-label")].map((label) => label.textContent);
  expect(groupsOf()).toEqual(["api"]);
  expect(button("more").disabled).toBe(true);
  button("fewer").click();
  expect(participantsOf(el)).toEqual(["web", "api", "bank"]);
  expect(groupsOf()).toEqual([]);
});

test("the reader leaves the sequence with the button, with Escape, or by choosing a step", async () => {
  const el = await ready(deepScenarioMap());
  el.setFilters({ tags: ["scenario/pay"] });
  const views = listen("view-change");
  el.showSequence();
  expect(views).toHaveLength(0); // a method call fires no event
  sequenceOf(el).querySelector<HTMLButtonElement>("button.back")!.click();
  await nextFrame();
  expect(el.sequenceOpen).toBe(false);
  expect(views.length).toBeGreaterThan(0);
  expect(el.getViewState()!.sequence).toBeUndefined();

  el.showSequence();
  sequenceOf(el).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  expect(el.sequenceOpen).toBe(false);

  el.showSequence();
  const whole = el.getViewState()!.w;
  expect(whole).toBeGreaterThan(0.9);
  const step = sequenceOf(el).querySelectorAll<SVGGElement>(".step")[1]!;
  step.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  expect(el.sequenceOpen).toBe(false);
  // The second step lies inside "api": the map has moved in to show that container.
  expect(el.getViewState()!.w).toBeLessThan(0.9);
});

test("the sequence follows the tags in focus and is part of a saved view", async () => {
  const source = await ready(deepScenarioMap());
  source.setFilters({ tags: ["scenario/pay"] });
  source.showSequence();
  const saved = JSON.parse(JSON.stringify(source.getViewState()));
  source.setFilters({ tags: [] });
  expect(source.sequenceOpen).toBe(false); // no scenario, nothing to show
  const el = await ready(deepScenarioMap());
  el.setViewState(saved);
  expect(el.sequenceOpen).toBe(true);
  expect(participantsOf(el)).toHaveLength(3);
  el.data = shopMap();
  expect(el.sequenceOpen).toBe(false);
});

test("the list of steps in the map key opens the sequence", async () => {
  const el = await ready(deepScenarioMap());
  el.setFilters({ tags: ["scenario/pay"] });
  openLegend(el);
  chip(el, "Show as a sequence").click();
  expect(el.sequenceOpen).toBe(true);
});

// ---- Perspectives ----------------------------------------------------------------

/** The scenario map with three perspectives. */
// ---- The paths view ----------------------------------------------------------------

/** A container with three lanes, a scenario through it, and a perspective that opens its paths. */
function lanesMap(): CompiledMap {
  return {
    version: 1,
    nodes: [
      n("t", { label: "Triage", layout: { lanes: ["Symptom", "Signal", "Look at"] } }),
      n("t/slow", { lane: "Symptom" }),
      n("t/crash", { lane: "Symptom" }),
      n("t/queue", { lane: "Signal" }),
      n("t/memory", { lane: "Signal" }),
      n("t/workers", { lane: "Look at" }),
      n("plain"),
    ],
    links: [
      { from: "t/slow", to: "t/queue", tags: ["scenario/slow"], step: 1 },
      { from: "t/queue", to: "t/workers", tags: ["scenario/slow"], step: 2 },
      { from: "t/crash", to: "t/memory" },
    ],
    perspectives: [
      { id: "paths", label: "As paths", paths: "t" },
      { id: "map", label: "The map" },
    ],
  };
}

const pathsOf = (el: PplotMapElement) => el.shadowRoot!.querySelector<HTMLElement>("[part=paths]")!;
const pathItem = (el: PplotMapElement, label: string) =>
  [...pathsOf(el).querySelectorAll<SVGGElement>("g.item")].find(
    (g) => g.querySelector(".label")!.textContent === label,
  )!;
const pathButton = (el: PplotMapElement, name: string) =>
  pathsOf(el).querySelector<HTMLButtonElement>(`button.${name}`)!;

test("the panel of a container with lanes opens its paths view, and the view goes back to the map", async () => {
  const el = await ready(lanesMap());
  const views = listen("view-change");
  const actions = () =>
    [...panelOf(el).querySelectorAll<HTMLButtonElement>("button.action")].map((b) => b.textContent);
  // A node without lanes does not offer the paths.
  el.select("plain");
  expect(actions()).not.toContain("Show as paths");
  el.select("t");
  const open = panelOf(el).querySelector<HTMLButtonElement>("button.action")!;
  expect(open.textContent).toBe("Show as paths");
  expect(el.pathsOpen).toBe(false);
  open.click();
  expect(el.pathsOpen).toBe(true);
  expect(pathsOf(el).querySelector("h2")!.textContent).toBe("Triage");
  expect([...pathsOf(el).querySelectorAll("text.heading")].map((t) => t.textContent)).toEqual([
    "Symptom",
    "Signal",
    "Look at",
  ]);
  expect(pathsOf(el).querySelectorAll("g.item").length).toBe(5);
  await nextFrame();
  expect(views.at(-1)!.detail.view.paths).toBe("t");
  pathButton(el, "back").click();
  expect(el.pathsOpen).toBe(false);
  expect(el.getViewState()!.paths).toBeUndefined();
});

test("the key L opens the paths of the container around the selection, and closes them again", async () => {
  // On a map without lanes the key does nothing.
  const plain = await ready();
  hotkey(plain, "l");
  expect(plain.pathsOpen).toBe(false);
  const el = await ready(lanesMap());
  el.select("t/queue");
  hotkey(el, "L");
  expect(el.pathsOpen).toBe(true);
  expect(pathsOf(el).querySelector("h2")!.textContent).toBe("Triage");
  // While the picture covers the map, the keys of the map do nothing.
  const before = el.getViewState();
  hotkey(el, "+");
  expect(el.getViewState()).toEqual(before);
  hotkey(el, "l");
  expect(el.pathsOpen).toBe(false);
  // Escape inside the view closes it too.
  expect(el.showPaths("t")).toBe(true);
  pathsOf(el).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  expect(el.pathsOpen).toBe(false);
  expect(el.showPaths("plain")).toBe(false);
  expect(el.showPaths("gone")).toBe(false);
});

test("a kept item can be shown on the map, and a double click goes there at once", async () => {
  const el = await ready(lanesMap());
  const selections = listen("node-select");
  el.showPaths("t");
  expect(pathButton(el, "show").disabled).toBe(true);
  pathItem(el, "memory").dispatchEvent(new MouseEvent("click", { bubbles: true }));
  expect(pathButton(el, "show").disabled).toBe(false);
  // The picture as a file keeps the paths that are kept shown.
  expect(el.exportPaths()).toContain('class="item middle on pinned"');
  pathButton(el, "show").click();
  expect(el.pathsOpen).toBe(false);
  expect(el.selected).toBe("t/memory");
  expect(selections.map((event) => event.detail.id)).toEqual(["t/memory"]);
  expect(el.exportPaths()).toBeNull();

  el.showPaths("t");
  pathItem(el, "workers").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
  expect(el.pathsOpen).toBe(false);
  expect(el.selected).toBe("t/workers");
});

test("a perspective and a saved view open the paths; the sequence and a new map close them", async () => {
  const el = await ready(lanesMap());
  choose(el, "paths");
  expect(el.pathsOpen).toBe(true);
  const saved = JSON.parse(JSON.stringify(el.getViewState()));
  expect(saved.paths).toBe("t");
  choose(el, "map");
  expect(el.pathsOpen).toBe(false);

  const other = await ready(lanesMap());
  other.setViewState(saved);
  expect(other.pathsOpen).toBe(true);
  // One picture covers the map: the sequence of a scenario takes the place of the paths.
  other.setFilters({ tags: ["scenario/slow"] });
  expect(other.showSequence()).toBe(true);
  expect(other.pathsOpen).toBe(false);
  other.showPaths("t");
  expect(other.sequenceOpen).toBe(false);
  other.setViewState({ ...saved, paths: null });
  expect(other.pathsOpen).toBe(false);
  other.showPaths("t");
  other.data = shopMap();
  expect(other.pathsOpen).toBe(false);
});

// ---- Arrow modes and processes -----------------------------------------------------

/** Four nodes in a ring of links; two of the links belong to a process each. */
function processMap(): CompiledMap {
  return {
    version: 1,
    tags: [{ id: "process/refund", label: "Refund", description: "Money goes back." }],
    nodes: [n("a"), n("b"), n("c"), n("d")],
    links: [
      { from: "a", to: "b", tags: ["process/checkout"] },
      { from: "b", to: "c", tags: ["process/refund"] },
      { from: "c", to: "d" },
      { from: "d", to: "a" },
    ],
    perspectives: [
      { id: "quiet", label: "Structure", arrows: "none" },
      { id: "plain", label: "Plain" },
    ],
  };
}

const processBarOf = (el: PplotMapElement) =>
  el.shadowRoot!.querySelector<HTMLElement>("[part=processes]")!;
const processButtons = (el: PplotMapElement) => [
  ...processBarOf(el).querySelectorAll<HTMLButtonElement>(".list button"),
];
const processButton = (el: PplotMapElement, label: string) =>
  processButtons(el).find((button) => button.textContent === label)!;
/** Chooses an arrow mode in the menu the way a reader does. */
function chooseMode(el: PplotMapElement, mode: string) {
  const menu = processBarOf(el).querySelector("select")!;
  menu.value = mode;
  menu.dispatchEvent(new Event("change"));
}

test("the process bar lists the processes, and chooses one alone or more with Shift", async () => {
  const el = await ready(processMap());
  const changes = listen("filter-change");
  expect(processBarOf(el).hidden).toBe(false);
  // Declared tags come first, then the others by name.
  expect(processButtons(el).map((b) => [b.textContent, b.title])).toEqual([
    ["Refund", "Money goes back.. 1 links"],
    ["checkout", "1 links"],
  ]);
  processButton(el, "checkout").click();
  expect(el.getFilters().tags).toEqual(["process/checkout"]);
  expect(processButton(el, "checkout").getAttribute("aria-pressed")).toBe("true");
  expect(changes.at(-1)!.detail).toEqual({
    hiddenKinds: [],
    tags: ["process/checkout"],
    conditions: [],
    arrows: "all",
    rules: [],
  });
  processButton(el, "Refund").dispatchEvent(
    new MouseEvent("click", { bubbles: true, shiftKey: true }),
  );
  expect(el.getFilters().tags).toEqual(["process/checkout", "process/refund"]);
  processButton(el, "Refund").click();
  expect(el.getFilters().tags).toEqual(["process/refund"]);
  processButton(el, "Refund").click();
  expect(el.getFilters().tags).toEqual([]);
  expect(processButtons(el).map((b) => b.getAttribute("aria-pressed"))).toEqual(["false", "false"]);
});

test("a map without links has no process bar", async () => {
  const el = await ready({ version: 1, nodes: [n("a"), n("b")] });
  expect(processBarOf(el).hidden).toBe(true);
});

test("with processes only, only their arrows are drawn, and the selected item keeps its own", async () => {
  const el = await ready(processMap());
  const hint = processBarOf(el).querySelector<HTMLElement>(".hint")!;
  expect(await curveCount(el)).toBe(4);
  expect(hint.hidden).toBe(true);
  chooseMode(el, "processes");
  expect(el.getFilters().arrows).toBe("processes");
  expect(await curveCount(el)).toBe(0);
  expect(hint.hidden).toBe(false);
  processButton(el, "checkout").click();
  expect(hint.hidden).toBe(true);
  expect(await curveCount(el)).toBe(1);
  // c has two links of its own: b to c (refund) and c to d.
  el.select("c");
  expect(await curveCount(el)).toBe(3);
  chooseMode(el, "none");
  expect(await curveCount(el)).toBe(2);
  el.select(null);
  expect(await curveCount(el)).toBe(0);
  // The mode is part of a saved view.
  const saved = JSON.parse(JSON.stringify(el.getViewState()));
  expect(saved.arrows).toBe("none");
  const other = await ready(processMap());
  other.setViewState(saved);
  expect(other.getFilters().arrows).toBe("none");
});

test("the map and a perspective set the mode, and the keys A, [ and ] change it", async () => {
  const el = await ready({ ...processMap(), arrows: "processes" });
  expect(el.getFilters().arrows).toBe("processes");
  // The map's own mode is not written into a saved view.
  expect(el.getViewState()!.arrows).toBeUndefined();
  hotkey(el, "a");
  expect(el.getFilters().arrows).toBe("none");
  hotkey(el, "A");
  expect(el.getFilters().arrows).toBe("all");
  hotkey(el, "]");
  expect(el.getFilters().tags).toEqual(["process/refund"]);
  hotkey(el, "]");
  expect(el.getFilters().tags).toEqual(["process/checkout"]);
  hotkey(el, "[");
  expect(el.getFilters().tags).toEqual(["process/refund"]);
  choose(el, "quiet");
  expect(el.getFilters().arrows).toBe("none");
  // A perspective without a mode brings back the map's own mode.
  choose(el, "plain");
  expect(el.getFilters().arrows).toBe("processes");
});

function perspectiveMap(): CompiledMap {
  return {
    ...deepScenarioMap(),
    links: [
      ...deepScenarioMap().links!,
      { from: "web", to: "bank", kind: "uses" },
      { from: "api", to: "bank", kind: "reads" },
    ],
    perspectives: [
      { id: "all", label: "Everything", description: "The whole map." },
      { id: "pay", label: "Paying", tags: ["scenario/pay"], sequence: true },
      { id: "data", label: "Data <b>only</b>", onlyKinds: ["reads"], focus: "api" },
      { id: "broken", focus: "nowhere" },
    ],
  };
}

const menuOf = (el: PplotMapElement) =>
  el.shadowRoot!.querySelector<HTMLSelectElement>("[part=perspectives] select")!;
const menuBoxOf = (el: PplotMapElement) =>
  el.shadowRoot!.querySelector<HTMLElement>("[part=perspectives]")!;
/** Chooses an entry of the menu the way a reader does. */
function choose(el: PplotMapElement, id: string) {
  menuOf(el).value = id;
  menuOf(el).dispatchEvent(new Event("change"));
}

test("the menu lists the perspectives of the map, and is hidden for a map without any", async () => {
  const el = await ready(perspectiveMap());
  expect(menuBoxOf(el).hidden).toBe(false);
  expect([...menuOf(el).options].map((option) => option.textContent)).toEqual([
    "Perspective…",
    "Everything",
    "Paying",
    "Data <b>only</b>",
    "broken",
  ]);
  expect(menuOf(el).querySelector("b")).toBeNull();
  expect(el.perspectives[0]).toEqual({
    id: "all",
    label: "Everything",
    description: "The whole map.",
  });
  expect(el.perspective).toBeNull();
  el.data = shopMap();
  expect(menuBoxOf(el).hidden).toBe(true);
  expect(el.perspectives).toEqual([]);
});

test("choosing a perspective sets its filters, its sequence and its start, and tells the page", async () => {
  const el = await ready(perspectiveMap());
  const changes = listen("perspective-change");
  const filters = listen("filter-change");
  const views = listen("view-change");
  choose(el, "pay");
  await nextFrame();
  expect(el.perspective).toBe("pay");
  expect(el.getFilters().tags).toEqual(["scenario/pay"]);
  expect(el.sequenceOpen).toBe(true);
  expect(changes.map((event) => event.detail)).toEqual([{ perspective: "pay" }]);
  expect(filters).toHaveLength(1);
  expect(views.length).toBeGreaterThan(0);
  expect(el.getViewState()!.perspective).toBe("pay");

  choose(el, "data");
  await nextFrame();
  // Only the "reads" links stay; the tags and the sequence of the earlier perspective go.
  expect(el.getFilters()).toEqual({
    hiddenKinds: ["", "uses"],
    tags: [],
    conditions: [],
    arrows: "all",
    rules: [],
  });
  expect(el.sequenceOpen).toBe(false);
  expect(el.getViewState()!.w).toBeLessThan(0.9); // the view moved in to "api"
  expect(menuOf(el).value).toBe("data");
});

test("a perspective is no longer in use after the reader changes a filter by hand", async () => {
  const el = await ready(perspectiveMap());
  choose(el, "data");
  const changes = listen("perspective-change");
  openLegend(el);
  chip(el, "uses").click();
  expect(el.perspective).toBeNull();
  expect(menuOf(el).value).toBe("");
  expect(changes.map((event) => event.detail)).toEqual([{ perspective: null }]);
  // Choosing "no perspective" in the menu keeps the view and drops only the name.
  choose(el, "pay");
  choose(el, "");
  expect(el.perspective).toBeNull();
  expect(el.getFilters().tags).toEqual(["scenario/pay"]);
});

test("showPerspective switches without events, and an unknown id changes nothing", async () => {
  const el = await ready(perspectiveMap());
  const changes = listen("perspective-change");
  expect(await el.showPerspective("nope")).toBe(false);
  expect(await el.showPerspective("pay")).toBe(true);
  expect(el.perspective).toBe("pay");
  expect(el.sequenceOpen).toBe(true);
  expect(changes).toHaveLength(0);
  // A perspective whose start does not exist starts on the whole map.
  expect(await el.showPerspective("broken")).toBe(true);
  expect(el.getViewState()!.w).toBeGreaterThan(0.9);
  el.setFilters({ tags: [] });
  expect(el.perspective).toBeNull();
});

test("the perspective attribute names the perspective a map starts with", async () => {
  const el = make();
  el.setAttribute("no-animation", "");
  el.setAttribute("perspective", "data");
  el.data = perspectiveMap();
  triggerResize(el, 1000, 600);
  await nextFrame();
  expect(el.perspective).toBe("data");
  expect(el.getFilters().hiddenKinds).toEqual(["", "uses"]);
  expect(el.getViewState()!.w).toBeLessThan(0.9); // it starts on "api", not on the whole map
  // Changing the attribute later switches the perspective.
  el.setAttribute("perspective", "pay");
  await nextFrame();
  expect(el.perspective).toBe("pay");
  expect(el.sequenceOpen).toBe(true);
});

test("a saved view keeps the perspective; a view with only its name takes its filters", async () => {
  const source = await ready(perspectiveMap());
  await source.showPerspective("data");
  const saved = JSON.parse(JSON.stringify(source.getViewState()));
  expect(saved.perspective).toBe("data");
  const el = await ready(perspectiveMap());
  el.setViewState(saved);
  expect(el.perspective).toBe("data");
  expect(el.getFilters().hiddenKinds).toEqual(["", "uses"]);
  // Written by hand: a place and the name of a perspective, nothing else.
  const short = await ready(perspectiveMap());
  short.setViewState({ node: null, x: 0.5, y: 0.5, w: 1, perspective: "pay" });
  expect(short.getFilters().tags).toEqual(["scenario/pay"]);
  expect(short.sequenceOpen).toBe(true);
  short.setViewState({ node: null, x: 0.5, y: 0.5, w: 1, perspective: "gone" });
  expect(short.perspective).toBeNull();
});

// ---- Hotkeys ---------------------------------------------------------------------

const helpOf = (el: PplotMapElement) => el.shadowRoot!.querySelector<HTMLElement>("[part=help]")!;
/** Presses a key on the canvas, as after a click on the map. */
function hotkey(el: PplotMapElement, key: string, init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent("keydown", {
    key,
    bubbles: true,
    composed: true,
    cancelable: true,
    ...init,
  });
  canvasOf(el).dispatchEvent(event);
  return event;
}

test("a click on the map gives it the focus, so that hotkeys work without the Tab key", async () => {
  const el = await ready();
  expect(canvasOf(el).tabIndex).toBe(-1);
  canvasOf(el).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  expect(el.shadowRoot!.activeElement).toBe(canvasOf(el));
});

test("Shift and an arrow key move the view by a step, and tell the page", async () => {
  const el = await ready();
  await el.zoomBy(3); // zoomed in, so that there is room to move
  const views = listen("view-change");
  const before = el.getViewState()!;
  const event = hotkey(el, "ArrowRight", { shiftKey: true });
  await nextFrame();
  expect(event.defaultPrevented).toBe(true);
  const after = el.getViewState()!;
  expect(after.x).toBeGreaterThan(before.x); // the view went to the right
  expect(after.y).toBeCloseTo(before.y, 9);
  expect(after.w).toBeCloseTo(before.w, 9);
  expect(views.length).toBeGreaterThan(0);
  hotkey(el, "ArrowUp", { shiftKey: true });
  await nextFrame();
  expect(el.getViewState()!.y).toBeLessThan(after.y);
  // The cursor did not move: no item got the keyboard cursor.
  expect(focusedItem(el)).toBeNull();
});

test("the keys of the view: zoom, whole map, up, and into the selected item", async () => {
  const el = await ready();
  const overview = el.getViewState()!.w;
  hotkey(el, "+");
  await nextFrame();
  expect(el.getViewState()!.w).toBeLessThan(overview);
  hotkey(el, "0");
  await nextFrame();
  expect(el.getViewState()!.w).toBeCloseTo(overview, 6);
  el.select("a");
  hotkey(el, "f");
  await nextFrame();
  const inside = el.getViewState()!.w;
  expect(inside).toBeLessThan(overview);
  hotkey(el, "u");
  await nextFrame();
  expect(el.getViewState()!.w).toBeGreaterThan(inside);
  // Keys with Ctrl or Cmd belong to the browser.
  const browserKey = hotkey(el, "0", { ctrlKey: true });
  expect(browserKey.defaultPrevented).toBe(false);
});

test("the keys of the panels: search, map key, list of keys", async () => {
  const el = await ready();
  hotkey(el, "m");
  expect(legendOf(el).hidden).toBe(false);
  hotkey(el, "M");
  expect(legendOf(el).hidden).toBe(true);
  hotkey(el, "?", { shiftKey: true });
  expect(helpOf(el).hidden).toBe(false);
  expect(helpOf(el).querySelectorAll("kbd").length).toBeGreaterThanOrEqual(12);
  expect(helpOf(el).textContent).toContain("Shift + arrows");
  hotkey(el, "Escape");
  expect(helpOf(el).hidden).toBe(true);
  hotkey(el, "/");
  const input = el.shadowRoot!.querySelector<HTMLInputElement>("[part=search] input")!;
  expect(el.shadowRoot!.activeElement).toBe(input);
  // While the reader types in the search box, letters are text, not hotkeys.
  input.dispatchEvent(
    new KeyboardEvent("keydown", { key: "m", bubbles: true, composed: true, cancelable: true }),
  );
  expect(legendOf(el).hidden).toBe(true);
});

test("digits switch perspectives, and S opens and closes the sequence", async () => {
  const el = await ready(perspectiveMap());
  const changes = listen("perspective-change");
  hotkey(el, "3");
  await nextFrame();
  expect(el.perspective).toBe("data");
  expect(changes.map((event) => event.detail)).toEqual([{ perspective: "data" }]);
  hotkey(el, "9"); // there is no ninth perspective
  expect(el.perspective).toBe("data");
  hotkey(el, "2");
  expect(el.perspective).toBe("pay");
  expect(el.sequenceOpen).toBe(true);
  // The sequence covers the map: keys that move the map do nothing now.
  const before = el.getViewState()!;
  hotkey(el, "+");
  await nextFrame();
  expect(el.getViewState()!.w).toBe(before.w);
  hotkey(el, "s");
  expect(el.sequenceOpen).toBe(false);
  hotkey(el, "s");
  expect(el.sequenceOpen).toBe(true);
  hotkey(el, "p");
  expect(el.shadowRoot!.activeElement).toBe(menuOf(el));
});

test("an arrow key pressed on the map starts the keyboard cursor in the tree", async () => {
  const el = await ready();
  canvasOf(el).focus();
  hotkey(el, "ArrowDown");
  await nextFrame();
  expect(focusedItem(el)!.textContent).toBe("a, group, 2 items inside");
  // From the tree, Shift and an arrow key still move the view and leave the cursor.
  press(el, "ArrowDown", { shiftKey: true });
  expect(focusedItem(el)!.textContent).toBe("a, group, 2 items inside");
});

// ---- Status, owner and bar labels --------------------------------------------------

/** A map whose first item has a status, an owner with a link and a bar with named parts. */
function indicationMap(ownerUrl = "https://example.com/teams/orders"): CompiledMap {
  return {
    version: 1,
    nodes: [
      n("api", {
        status: "warn",
        owner: { name: "<b>Orders</b> team", url: ownerUrl },
        bar: [
          { value: 3, tone: "teal", label: "passed" },
          { value: 1, tone: "coral", label: "failed" },
        ],
      }),
      n("db", { bar: [{ value: 2 }] }),
    ],
  };
}

test("the detail panel shows the status, the owner as a link, and what the bar parts mean", async () => {
  const el = await ready(indicationMap());
  el.select("api");
  const panel = panelOf(el);
  expect(panel.querySelector(".status")!.textContent).toBe("●Status: Warning");
  const link = panel.querySelector<HTMLAnchorElement>(".owner a")!;
  expect(link.textContent).toBe("<b>Orders</b> team"); // text, never markup
  expect(link.getAttribute("href")).toBe("https://example.com/teams/orders");
  expect(link.rel).toContain("noopener");
  expect(panel.querySelector(".owner b")).toBeNull();
  expect([...panel.querySelectorAll("ul.bar li")].map((item) => item.textContent)).toEqual([
    "■passed: 3 (75%)",
    "■failed: 1 (25%)",
  ]);
  // A bar without names gets no list, and an item without a status no status line.
  el.select("db");
  expect(panel.querySelector("ul.bar")).toBeNull();
  expect(panel.querySelector(".status")).toBeNull();
  expect(panel.querySelector(".owner")).toBeNull();
});

test("an owner's address that is not a safe web address is shown as text, not as a link", async () => {
  const el = await ready(indicationMap("javascript:alert(1)"));
  el.select("api");
  expect(panelOf(el).querySelector(".owner a")).toBeNull();
  expect(panelOf(el).querySelector(".owner")!.textContent).toBe("Owner: <b>Orders</b> team");
});

test("the tooltip and the tree for screen readers say the status and the owner in words", async () => {
  const el = await ready(indicationMap());
  const index = buildIndex(indicationMap());
  const { layout } = computeLayout(index);
  const place = nodePlacement(
    fitNode(index, layout, ROOT, { width: 1000, height: 600 }),
    index,
    layout,
    0,
  );
  canvasOf(el).dispatchEvent(
    new PointerEvent("pointermove", {
      pointerId: 1,
      clientX: place.left + place.width / 2,
      clientY: place.top + place.height / 2,
    }),
  );
  const lines = [...tooltipOf(el).children].map((line) => line.textContent);
  expect(lines).toContain("Status: Warning");
  expect(lines).toContain("Owner: <b>Orders</b> team");
  expect(lines).toContain("passed 3 · failed 1");
  treeOf(el).focus();
  expect(focusedItem(el)!.textContent).toBe("api, note, status warning, owner <b>Orders</b> team");
});

// ---- Breadcrumbs and minimap -------------------------------------------------------

const crumbsOf = (el: PplotMapElement) =>
  el.shadowRoot!.querySelector<HTMLElement>("[part=breadcrumbs]")!;
const crumbTexts = (el: PplotMapElement) =>
  [...crumbsOf(el).querySelectorAll("button.crumb")].map((button) => button.textContent);
const minimapOf = (el: PplotMapElement) =>
  el.shadowRoot!.querySelector<HTMLElement>("[part=minimap]")!;

test("the breadcrumb line shows the path to the item in the centre of the view", async () => {
  const el = await ready(deepMap(4));
  await el.flyTo("c0/c1/c2");
  await nextFrame();
  expect(el.location).toBe("c0/c1/c2");
  expect(crumbsOf(el).hidden).toBe(false);
  expect(crumbTexts(el)).toEqual(["Map", "c0", "c1", "c2"]);
  const last = crumbsOf(el).querySelectorAll("button.crumb")[3]!;
  expect(last.getAttribute("aria-current")).toBe("location");
  // The centre item is what F flies into when nothing is selected.
  await el.fit();
  await nextFrame();
  expect(el.location).not.toBe("c0/c1/c2");
});

test("a click on a crumb flies to that container, and the first crumb shows the whole map", async () => {
  const el = await ready(deepMap(4));
  const whole = el.getViewState()!;
  await el.flyTo("c0");
  const atOuter = el.getViewState()!;
  await el.flyTo("c0/c1/c2");
  await nextFrame();
  const views = listen("view-change");
  crumbsOf(el).querySelectorAll<HTMLButtonElement>("button.crumb")[1]!.click(); // "c0"
  await nextFrame();
  expect(views.length).toBeGreaterThan(0);
  expect(el.getViewState()).toEqual(atOuter); // the same view as flying to "c0"
  crumbsOf(el).querySelector<HTMLButtonElement>("button.crumb")!.click(); // "Map"
  await nextFrame();
  expect(el.getViewState()).toEqual(whole);
});

test("names from the map are shown as text in the breadcrumb line", async () => {
  const map: CompiledMap = { version: 1, nodes: [n("a", { label: "<b>bold</b>" }), n("a/x")] };
  const el = await ready(map);
  await el.flyTo("a");
  await nextFrame();
  expect(crumbTexts(el)).toContain("<b>bold</b>");
  expect(crumbsOf(el).querySelector("b")).toBeNull();
});

const separatorsOf = (el: PplotMapElement) => [
  ...crumbsOf(el).querySelectorAll<HTMLButtonElement>("button.separator"),
];
const menuColumns = (el: PplotMapElement) => [
  ...crumbsOf(el).querySelectorAll<HTMLElement>(".crumb-menu .column"),
];
const rowNames = (column: HTMLElement) =>
  [...column.querySelectorAll(".row .name")].map((name) => name.textContent);
/** The row of an item in a column of the menu. */
const rowOf = (column: HTMLElement, name: string) =>
  [...column.querySelectorAll<HTMLElement>(".row")].find(
    (row) => row.querySelector(".name")!.textContent === name,
  )!;

/** Two branches with three levels each, for walking the tree through the menus. */
function branchMap(): CompiledMap {
  return {
    version: 1,
    nodes: [
      n("shop"),
      n("shop/orders"),
      n("shop/orders/web"),
      n("shop/orders/web/Controller", { label: "<i>Controller</i>" }),
      n("shop/orders/domain"),
      n("shop/billing"),
      n("shop/billing/api"),
      n("bank"),
    ],
  };
}

test("a separator of the breadcrumb line opens a menu of the items inside its crumb", async () => {
  const el = await ready(branchMap());
  await el.flyTo("shop/orders");
  await nextFrame();
  // Every crumb with items inside is followed by a separator: Map, shop, orders.
  expect(crumbTexts(el).slice(0, 3)).toEqual(["Map", "shop", "orders"]);
  const [afterMap, afterShop] = separatorsOf(el);
  expect(afterMap!.getAttribute("aria-label")).toBe("Items of the map");
  expect(afterShop!.getAttribute("aria-label")).toBe("Items inside shop");
  expect(menuColumns(el)).toHaveLength(0);
  afterShop!.click();
  expect(afterShop!.getAttribute("aria-expanded")).toBe("true");
  expect(menuColumns(el)).toHaveLength(1);
  expect(rowNames(menuColumns(el)[0]!)).toEqual(["orders", "billing"]);
  // The first item has the focus, so the menu can be used with the keyboard at once.
  expect(el.shadowRoot!.activeElement!.textContent).toBe("●orders");
  // The same separator closes it again; another separator opens its own menu.
  afterShop!.click();
  expect(menuColumns(el)).toHaveLength(0);
  expect(afterShop!.getAttribute("aria-expanded")).toBe("false");
  afterMap!.click();
  expect(rowNames(menuColumns(el)[0]!)).toEqual(["shop", "bank"]);
  // "bank" has nothing inside: it has no button for a next level.
  expect(rowOf(menuColumns(el)[0]!, "bank").querySelector(".more")).toBeNull();
});

test("an item of the menu opens the next level beside it, down to any depth", async () => {
  const el = await ready(branchMap());
  await el.flyTo("shop");
  await nextFrame();
  separatorsOf(el)[0]!.click(); // the items of the map
  const first = () => menuColumns(el)[0]!;
  // Pointing at an item with items inside opens them as the next column.
  rowOf(first(), "shop").dispatchEvent(new PointerEvent("pointerenter"));
  expect(menuColumns(el)).toHaveLength(2);
  expect(rowNames(menuColumns(el)[1]!)).toEqual(["orders", "billing"]);
  expect(rowOf(first(), "shop").classList.contains("open")).toBe(true);
  // The button of an item does the same, for touch and for the keyboard.
  rowOf(menuColumns(el)[1]!, "orders").querySelector<HTMLButtonElement>(".more")!.click();
  expect(menuColumns(el)).toHaveLength(3);
  expect(rowNames(menuColumns(el)[2]!)).toEqual(["web", "domain"]);
  // Pointing at another item of an earlier column replaces what was open after it.
  rowOf(menuColumns(el)[1]!, "billing").dispatchEvent(new PointerEvent("pointerenter"));
  expect(menuColumns(el)).toHaveLength(3);
  expect(rowNames(menuColumns(el)[2]!)).toEqual(["api"]);
  // Pointing at an item with nothing inside closes the deeper columns.
  rowOf(first(), "bank").dispatchEvent(new PointerEvent("pointerenter"));
  expect(menuColumns(el)).toHaveLength(1);
});

test("choosing an item of the menu flies to it and closes the menu", async () => {
  const el = await ready(branchMap());
  await el.flyTo("shop");
  await nextFrame();
  const views = listen("view-change");
  separatorsOf(el)[0]!.click();
  rowOf(menuColumns(el)[0]!, "shop").querySelector<HTMLButtonElement>(".more")!.click();
  rowOf(menuColumns(el)[1]!, "orders").querySelector<HTMLButtonElement>(".more")!.click();
  rowOf(menuColumns(el)[2]!, "web").querySelector<HTMLButtonElement>(".more")!.click();
  // Names from the map are text in the menu, never markup.
  expect(rowNames(menuColumns(el)[3]!)).toEqual(["<i>Controller</i>"]);
  expect(crumbsOf(el).querySelector("i")).toBeNull();
  rowOf(menuColumns(el)[3]!, "<i>Controller</i>").querySelector<HTMLButtonElement>(".go")!.click();
  await nextFrame();
  expect(menuColumns(el)).toHaveLength(0);
  expect(el.location).toBe("shop/orders/web/Controller");
  expect(views.length).toBeGreaterThan(0);
});

test("the menu is used with the arrow keys, and Escape gives the focus back", async () => {
  const el = await ready(branchMap());
  await el.flyTo("shop");
  await nextFrame();
  const opener = separatorsOf(el)[0]!;
  opener.click();
  const key = (name: string) => {
    const event = new KeyboardEvent("keydown", {
      key: name,
      bubbles: true,
      composed: true,
      cancelable: true,
    });
    el.shadowRoot!.activeElement!.dispatchEvent(event);
    return event;
  };
  const focused = () => el.shadowRoot!.activeElement!.textContent;
  const whole = el.getViewState();
  expect(focused()).toBe("●shop");
  key("ArrowDown");
  expect(focused()).toBe("●bank");
  key("ArrowDown"); // from the last item round to the first
  expect(focused()).toBe("●shop");
  key("ArrowRight");
  expect(menuColumns(el)).toHaveLength(2);
  expect(focused()).toBe("●orders");
  key("End");
  expect(focused()).toBe("●billing");
  key("ArrowLeft");
  expect(focused()).toBe("●shop");
  expect(menuColumns(el)).toHaveLength(1);
  // The arrow keys did not reach the map: the view and the keyboard cursor are as before.
  expect(el.getViewState()).toEqual(whole);
  expect(treeOf(el).contains(el.shadowRoot!.activeElement)).toBe(false);
  const closing = key("Escape");
  expect(closing.defaultPrevented).toBe(true);
  expect(menuColumns(el)).toHaveLength(0);
  expect(el.shadowRoot!.activeElement).toBe(opener);
});

test("a press outside the breadcrumb line, a move of the view and a new map close the menu", async () => {
  const el = await ready(branchMap());
  await el.flyTo("shop");
  await nextFrame();
  separatorsOf(el)[0]!.click();
  canvasOf(el).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true }));
  expect(menuColumns(el)).toHaveLength(0);
  separatorsOf(el)[0]!.click();
  expect(menuColumns(el)).toHaveLength(1);
  await el.flyTo("shop/orders/web"); // the path of the line changes
  await nextFrame();
  expect(menuColumns(el)).toHaveLength(0);
  separatorsOf(el)[0]!.click();
  el.data = shopMap();
  expect(menuColumns(el)).toHaveLength(0);
});

test("the minimap appears when the view shows only a part of the map", async () => {
  const el = await ready();
  await nextFrame();
  expect(minimapOf(el).hidden).toBe(true); // the whole map is in view
  await el.zoomBy(3);
  await nextFrame();
  expect(minimapOf(el).hidden).toBe(false);
  const canvas = minimapOf(el).querySelector("canvas")!;
  expect(canvas.width).toBeGreaterThan(0);
  // It draws the background, the items, and the frame of the view in the accent colour.
  const calls = (canvas.getContext("2d") as unknown as FakeContext).calls;
  expect(calls.filter((c) => c.op === "fillRect").length).toBeGreaterThan(3);
  expect(calls.some((c) => c.op === "set strokeStyle" && c.args[0] === LIGHT_THEME.accent)).toBe(
    true,
  );
  await el.fit();
  await nextFrame();
  expect(minimapOf(el).hidden).toBe(true);
  expect(minimapOf(el).getAttribute("aria-hidden")).toBe("true");
});

test("a press on the minimap brings that place into the view", async () => {
  const el = await ready();
  await el.zoomBy(4);
  await nextFrame();
  const canvas = minimapOf(el).querySelector("canvas")!;
  // The simulated DOM has no layout: say where the minimap is on the page.
  canvas.getBoundingClientRect = () =>
    ({ left: 800, top: 480, width: 180, height: 112 }) as DOMRect;
  const views = listen("view-change");
  const press = (x: number, y: number, type = "pointerdown", buttons = 1) =>
    minimapOf(el).dispatchEvent(
      new PointerEvent(type, { clientX: x, clientY: y, buttons, bubbles: true, cancelable: true }),
    );
  press(800 + 180 * 0.25, 480 + 112 * 0.5); // a quarter from the left, half-way down
  await nextFrame();
  const left = el.getViewState()!;
  press(800 + 180 * 0.75, 480 + 112 * 0.5, "pointermove"); // dragged to three quarters
  await nextFrame();
  const right = el.getViewState()!;
  expect(views.length).toBeGreaterThan(0);
  expect(right).not.toEqual(left);
  // A move without a pressed button does nothing.
  press(800, 480, "pointermove", 0);
  await nextFrame();
  expect(el.getViewState()).toEqual(right);
});

// ---- Colours and themes ----------------------------------------------------------

test("the theme attribute chooses the look, whatever the system asks for", async () => {
  const el = await ready();
  expect(el.getTheme()).toEqual(LIGHT_THEME);
  el.setAttribute("theme", "dark");
  expect(el.getTheme()).toEqual(DARK_THEME);
  await nextFrame();
  // The canvas is cleared with the background of the look in force.
  const fills = contextOf(el)
    .calls.filter((c) => c.op === "set fillStyle")
    .map((c) => c.args[0]);
  expect(fills).toContain(DARK_THEME.background);
  el.setAttribute("theme", "light");
  expect(el.getTheme()).toEqual(LIGHT_THEME);
  el.removeAttribute("theme");
  expect(el.getTheme()).toEqual(LIGHT_THEME); // the test system asks for light
});

test("colour variables set by the page are used for drawing", async () => {
  const el = await ready();
  // The simulated DOM does not compute custom properties, so the answer of the browser is
  // given here: it says what the page set on the element.
  const realGetComputedStyle = globalThis.getComputedStyle;
  const set: Record<string, string> = { "--pplot-accent": "#FF0000", "--pplot-font": "Georgia" };
  globalThis.getComputedStyle = ((element: Element) => ({
    getPropertyValue: (property: string) => (element === el ? (set[property] ?? "") : ""),
  })) as unknown as typeof getComputedStyle;
  try {
    el.refreshTheme();
    expect(el.getTheme().accent).toBe("#FF0000");
    expect(el.getTheme().font).toBe("Georgia");
    expect(el.getTheme().text).toBe(LIGHT_THEME.text);
    // A change of the class or the style attribute makes the element read the colours again.
    set["--pplot-accent"] = "#00FF00";
    el.setAttribute("class", "brand");
    expect(el.getTheme().accent).toBe("#00FF00");
    set["--pplot-accent"] = "#0000FF";
    el.setAttribute("style", "--pplot-accent: #0000FF");
    expect(el.getTheme().accent).toBe("#0000FF");
    el.select("e");
    await nextFrame();
    const strokes = contextOf(el)
      .calls.filter((c) => c.op === "set strokeStyle")
      .map((c) => c.args[0]);
    expect(strokes).toContain("#0000FF"); // the border of the selected card
  } finally {
    globalThis.getComputedStyle = realGetComputedStyle;
  }
});

const outlineOf = (el: PplotMapElement) =>
  el.shadowRoot!.querySelector<HTMLElement>("[part=outline]")!;
const outlineRowsOf = (el: PplotMapElement) =>
  [...outlineOf(el).querySelectorAll<HTMLElement>("li.row")].map(
    (row) => row.querySelector(".text")!.textContent,
  );

test("the outline lists the tree, folds and unfolds, and takes the place of the map key", async () => {
  const el = await ready();
  expect(el.outlineOpen).toBe(false);
  el.shadowRoot!.querySelector<HTMLButtonElement>(
    'button[aria-label="Map key and filters"]',
  )!.click();
  el.showOutline();
  expect(el.outlineOpen).toBe(true);
  expect(el.shadowRoot!.querySelector<HTMLElement>("[part=legend]")!.hidden).toBe(true);
  expect(outlineRowsOf(el)).toEqual(["a", "e"]);
  // Unfolding "a" shows its children; the row says how many links it has.
  const row = outlineOf(el).querySelector<HTMLElement>("li.row")!;
  expect(row.getAttribute("aria-expanded")).toBe("false");
  row.querySelector<HTMLButtonElement>("button.fold")!.click();
  expect(outlineRowsOf(el)).toEqual(["a", "b", "c", "e"]);
  expect(el.getViewState()!.outline).toBe(true);
  // The filter shows the matches with the path to them.
  const filter = outlineOf(el).querySelector<HTMLInputElement>("input")!;
  filter.value = "d";
  filter.dispatchEvent(new Event("input"));
  expect(outlineRowsOf(el)).toEqual(["a", "b", "d"]);
  // The key O and the close button close it.
  outlineOf(el).querySelector<HTMLButtonElement>("button.close")!.click();
  expect(el.outlineOpen).toBe(false);
});

test("choosing a row selects the item, and its links become arcs to the other rows", async () => {
  const el = await ready(linkedMap());
  el.showOutline();
  const selections = listen("node-select");
  const nameOf = (text: string) =>
    [...outlineOf(el).querySelectorAll<HTMLButtonElement>("button.name")].find((button) =>
      button.textContent!.endsWith(text),
    )!;
  nameOf("e").click();
  expect(el.selected).toBe("e");
  expect(selections.map((event) => event.detail.id)).toEqual(["e"]);
  const arcs = [...outlineOf(el).querySelectorAll("svg.arcs path.arc")];
  expect(arcs.length).toBeGreaterThan(0);
  // The row of e is marked as the one whose links are drawn.
  expect(outlineOf(el).querySelector("li.row.focus .text")!.textContent).toBe("e");
  // Selecting on the map moves the outline's focus too.
  el.select("a");
  expect(outlineOf(el).querySelector("li.row.focus .text")!.textContent).toBe("a");
});

test("keys move between rows of the outline without moving the map", async () => {
  const el = await ready();
  el.showOutline();
  const buttons = () => [...outlineOf(el).querySelectorAll<HTMLButtonElement>("button.name")];
  buttons()[0]!.focus();
  const key = (name: string) =>
    el.shadowRoot!.activeElement!.dispatchEvent(
      new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, composed: true }),
    );
  const before = el.getViewState();
  key("ArrowRight"); // unfold "a"
  expect(outlineRowsOf(el)).toEqual(["a", "b", "c", "e"]);
  key("ArrowDown");
  expect(el.shadowRoot!.activeElement!.textContent).toContain("b");
  key("ArrowLeft"); // b has children folded: go to the parent row
  expect(el.shadowRoot!.activeElement!.textContent).toContain("a");
  expect(el.getViewState()).toEqual(before);
});

test("the controls share one layer: the toolbar holds search, perspectives and breadcrumbs", async () => {
  const el = await ready();
  const root = el.shadowRoot!;
  const toolbar = root.querySelector<HTMLElement>("[part=toolbar]")!;
  expect([...toolbar.children].map((child) => child.getAttribute("part"))).toEqual([
    "search",
    "perspectives",
    "processes",
    "reach",
    "breadcrumbs",
    "caption",
  ]);
  const layer = toolbar.parentElement!;
  for (const part of ["panel", "legend", "help", "minimap", "controls"]) {
    expect(layer.contains(root.querySelector(`[part=${part}]`))).toBe(true);
  }
  // The map's own canvas is still the first canvas; the minimap's comes later.
  expect(root.querySelector("canvas")!.parentNode).toBe(root);
});

test("the list of keys takes the place of the minimap while it is open", async () => {
  const el = await ready();
  const root = el.shadowRoot!;
  const stack = root.querySelector<HTMLElement>("[part=minimap]")!.parentElement!;
  expect(stack.contains(root.querySelector("[part=help]"))).toBe(true);
  const keys = root.querySelector<HTMLButtonElement>('button[aria-label="Keys"]')!;
  keys.click();
  expect(stack.classList.contains("help-open")).toBe(true);
  keys.click();
  expect(stack.classList.contains("help-open")).toBe(false);
});

test("the sizes of the controls come from the size tokens", async () => {
  const el = await ready();
  const own = el.shadowRoot!.querySelector("style")!.textContent!.replace(themeCss(), "");
  for (const name of ["font-size", "radius", "space", "shadow"]) {
    expect(own).toContain(`var(--_${name})`);
  }
  // 999px is the usual way to make a chip fully round; it does not depend on a size.
  expect(own).not.toMatch(/border-radius: (?!999px)\d+px/);
  expect(own).not.toMatch(/font-size: \d+px/);
});

test("the stylesheet of the element has no colour outside the tokens", async () => {
  const el = await ready();
  const css = el.shadowRoot!.querySelector("style")!.textContent!;
  expect(css).toContain(themeCss());
  const own = css.replace(themeCss(), "");
  expect(own.match(/#[0-9A-Fa-f]{3,8}\b/g)).toBeNull();
  expect(own).not.toContain("prefers-color-scheme");
  expect(own).toContain("var(--_surface)");
});

// ---- Right-angle arrows (the default style) ------------------------------------------

/** A sized, ready element with the default arrow style. */
async function readyDefault(map: CompiledMap) {
  const el = make();
  el.setAttribute("no-animation", "");
  el.data = map;
  triggerResize(el, 1000, 600);
  await nextFrame();
  await nextFrame();
  return el;
}

/** Two cards at different heights with one link: the arrow needs corners. */
function stairMap(): CompiledMap {
  return {
    version: 1,
    nodes: [
      n("p", { layout: { strategy: "grid", columns: 2 } }),
      n("p/a"),
      n("p/b"),
      n("p/c"),
      n("p/d"),
    ],
    links: [{ from: "p/a", to: "p/d", kind: "calls" }],
  };
}

test("by default an arrow is drawn with right angles and rounded corners", async () => {
  const el = await readyDefault(stairMap());
  const ops = contextOf(el).calls.map((c) => c.op);
  expect(ops).toContain("arcTo");
  expect(ops).not.toContain("bezierCurveTo");
  const corner = contextOf(el).calls.find((c) => c.op === "arcTo")!.args as number[];
  expect(corner[4]).toBe(8); // the corner radius
});

test("a right-angle arrow can be clicked on any of its pieces", async () => {
  const el = await readyDefault(stairMap());
  const selections = listen("link-select");
  // The first corner of the route lies on the arrow (the rounding moves it by a few pixels).
  const corner = contextOf(el).calls.find((c) => c.op === "arcTo")!.args as number[];
  click(el, corner[0]!, corner[1]!);
  expect(selections).toHaveLength(1);
  expect(selections[0]!.detail.from).toBe("p/a");
  expect(selections[0]!.detail.to).toBe("p/d");
});

test("the link-style attribute switches to curves and back", async () => {
  const el = await readyDefault(stairMap());
  const curvesBefore = contextOf(el).calls.filter((c) => c.op === "bezierCurveTo").length;
  el.setAttribute("link-style", "curved");
  await nextFrame();
  expect(contextOf(el).calls.filter((c) => c.op === "bezierCurveTo").length).toBe(curvesBefore + 1);
  const cornersBefore = contextOf(el).calls.filter((c) => c.op === "arcTo").length;
  el.removeAttribute("link-style");
  await nextFrame();
  expect(contextOf(el).calls.filter((c) => c.op === "arcTo").length).toBeGreaterThan(cornersBefore);
});

test("an arrow keeps its right angles near the view and becomes a curve far from it", async () => {
  const el = await readyDefault(linkedMap());
  const curves = () => contextOf(el).calls.filter((c) => c.op === "bezierCurveTo").length;
  const corners = () =>
    contextOf(el).calls.filter((c) => c.op === "arcTo" || c.op === "lineTo").length;
  await el.flyTo("a"); // "e" is just outside the view: still near
  await nextFrame();
  const cornersBefore = corners();
  await el.zoomBy(1.0001);
  await nextFrame();
  expect(curves()).toBe(0);
  expect(corners()).toBeGreaterThan(cornersBefore);
});

test("an arrow to something far away keeps its right angles and gets a label on its line", async () => {
  // Six cards in one row, linked from the first to the last. Looking at the first card,
  // the last one is several views away.
  const row = Array.from({ length: 6 }, (_, i) => n(`p/c${i}`));
  const el = await readyDefault({
    version: 1,
    nodes: [n("p", { layout: { strategy: "grid", columns: 6 } }), ...row],
    links: [{ from: "p/c0", to: "p/c5" }],
  });
  await el.flyTo("p/c0");
  await nextFrame();
  const count = (op: string) => contextOf(el).calls.filter((c) => c.op === op).length;
  const before = contextOf(el).calls.length;
  await el.zoomBy(1.0001);
  await nextFrame();
  expect(count("bezierCurveTo")).toBe(0); // never a curve
  const frame = contextOf(el).calls.slice(before);
  // The line is given to the canvas with numbers near the view, although the card is far away.
  for (const call of frame.filter((c) => c.op === "lineTo" || c.op === "moveTo")) {
    for (const value of call.args as number[]) expect(Math.abs(value)).toBeLessThan(2000);
  }
  // The far end is named by a label where the line leaves the view: at its right border.
  const label = frame.find((c) => c.op === "fillText" && c.args[0] === "→ c5")!;
  expect(label).toBeDefined();
  expect(label.args[1] as number).toBeGreaterThan(900);
});

/** Three cards in one row, linked from the first to the last: the middle card is in the way. */
function rowOfThree(): CompiledMap {
  return {
    version: 1,
    nodes: [n("p", { layout: { strategy: "grid", columns: 3 } }), n("p/a"), n("p/b"), n("p/c")],
    links: [{ from: "p/a", to: "p/c" }],
  };
}
const isHiddenDash = (c: { op: string; args: unknown[] }) =>
  c.op === "setLineDash" && (c.args[0] as number[]).join() === "3,4";

test("an arrow goes around a card in its way, so no part of it is behind the card", async () => {
  const el = await readyDefault(rowOfThree());
  const before = contextOf(el).calls.length;
  await el.zoomBy(1.0001);
  await nextFrame();
  const frame = contextOf(el).calls.slice(before);
  // A way with corners, in place of one straight line through the middle card.
  expect(frame.filter((c) => c.op === "arcTo").length).toBeGreaterThanOrEqual(2);
  expect(frame.some(isHiddenDash)).toBe(false);
});

test("the part of an arrow that a card covers is drawn again over the card, dashed", async () => {
  // With detours switched off, the line runs behind the card in the middle.
  const el = await readyDefault(rowOfThree());
  el.config = { arrows: { maxDetours: 0 } };
  await nextFrame();
  const before = contextOf(el).calls.length;
  await el.zoomBy(1.0001);
  await nextFrame();
  const frame = contextOf(el).calls.slice(before);
  const dashed = frame.findIndex(isHiddenDash);
  expect(dashed).toBeGreaterThan(-1);
  // It is drawn after the cards: no card text comes after it.
  expect(frame.slice(dashed).some((c) => c.op === "fillText")).toBe(false);
  // The dashed part lies inside the card in the middle, at the height of the arrow.
  const from = frame.slice(dashed).find((c) => c.op === "moveTo")!.args as number[];
  const to = frame.slice(dashed).find((c) => c.op === "lineTo")!.args as number[];
  // The view is 1000 wide, and the middle card of a row of three is at its centre.
  expect(Math.min(from[0]!, to[0]!)).toBeLessThan(500);
  expect(Math.max(from[0]!, to[0]!)).toBeGreaterThan(500);
  expect(from[1]).toBe(to[1]);
});

test("two cards that are too close for a route are joined by a curve", async () => {
  // Twenty cards in one container: at the overview neighbours are less than 14 pixels apart,
  // which is too little for a route with corners.
  const cards = Array.from({ length: 20 }, (_, i) => n(`p/c${i}`));
  const el = await readyDefault({
    version: 1,
    nodes: [n("p", { layout: { strategy: "grid", columns: 5 } }), ...cards],
    links: [{ from: "p/c0", to: "p/c1" }],
  });
  await nextFrame();
  expect(contextOf(el).calls.some((c) => c.op === "bezierCurveTo")).toBe(true);
});

test("an arrow between two cards that both left the view stays while its line crosses the view", async () => {
  // Three cards in a row with a link from the first to the last. Looking at the middle
  // card, both ends are outside the view, but the arrow passes right through it.
  const map: CompiledMap = {
    version: 1,
    nodes: [
      n("p", { layout: { strategy: "grid", columns: 3 } }),
      n("p/left"),
      n("p/mid"),
      n("p/right"),
    ],
    links: [{ from: "p/left", to: "p/right", kind: "calls" }],
  };
  const el = await ready(map);
  await el.flyTo("p/mid");
  await el.zoomBy(1.2);
  await nextFrame();
  const before = contextOf(el).calls.filter((c) => c.op === "stroke").length;
  const strokesBefore = contextOf(el).calls.filter(
    (c) => c.op === "bezierCurveTo" || c.op === "arcTo" || c.op === "lineTo",
  ).length;
  await el.zoomBy(1.0001);
  await nextFrame();
  expect(contextOf(el).calls.filter((c) => c.op === "stroke").length).toBeGreaterThan(before);
  // The arrow is still drawn: a curve or a routed line appears in the new frame.
  const linesNow = contextOf(el).calls.filter(
    (c) => c.op === "bezierCurveTo" || c.op === "arcTo" || c.op === "lineTo",
  ).length;
  expect(linesNow).toBeGreaterThan(strokesBefore);
  expect(el.shadowRoot!.querySelector("canvas")).not.toBeNull();
});

test("an arrow whose middle is in the centre of the view keeps its right angles, however far its cards are", async () => {
  // Six cards in one row, linked from the first to the last. Looking at the third card,
  // both ends are far outside the view, but the middle of the arrow is in the centre.
  const row = Array.from({ length: 6 }, (_, i) => n(`p/c${i}`));
  const el = await readyDefault({
    version: 1,
    nodes: [n("p", { layout: { strategy: "grid", columns: 6 } }), ...row],
    links: [{ from: "p/c0", to: "p/c5", kind: "calls" }],
  });
  await el.flyTo("p/c2");
  await nextFrame();
  const count = (op: string) => contextOf(el).calls.filter((c) => c.op === op).length;
  const [curvesBefore, strokesBefore] = [count("bezierCurveTo"), count("stroke")];
  await el.zoomBy(1.0001);
  await nextFrame();
  expect(count("bezierCurveTo")).toBe(curvesBefore); // still not a curve
  expect(count("stroke")).toBeGreaterThan(strokesBefore); // and still drawn
  // Every coordinate given to the canvas stays near the view, although the cards are far away.
  const lines = contextOf(el).calls.filter((c) => c.op === "lineTo" || c.op === "moveTo");
  for (const call of lines) {
    for (const value of call.args as number[]) expect(Math.abs(value)).toBeLessThan(2000);
  }
  // With the arrow in focus its pill is always shown: it sits on the visible part of the arrow.
  el.select("p/c0");
  await nextFrame();
  const pill = [...contextOf(el).calls]
    .reverse()
    .find((c) => c.op === "fillText" && c.args[0] === "calls");
  expect(pill).toBeDefined();
  expect(pill!.args[1] as number).toBeGreaterThanOrEqual(0);
  expect(pill!.args[1] as number).toBeLessThanOrEqual(1000);
});

// ---- Reach: what an item leads to, and the path between two items ---------------------

/** Five cards in a row: a to b to c to d, and e that also leads to c. */
function chainMap(): CompiledMap {
  return {
    version: 1,
    nodes: [n("a"), n("b"), n("c"), n("d"), n("e")],
    links: [
      { from: "a", to: "b" },
      { from: "b", to: "c" },
      { from: "c", to: "d" },
      { from: "e", to: "c" },
    ],
    perspectives: [
      { id: "impact", label: "What needs c", reach: { node: "c", direction: "upstream" } },
      { id: "way", label: "From a to d", reach: { node: "a", to: "d" } },
      { id: "map", label: "The map" },
    ],
  };
}

const reachBarOf = (el: PplotMapElement) =>
  el.shadowRoot!.querySelector<HTMLElement>("[part=reach]")!;
const reachText = (el: PplotMapElement, part: string) =>
  reachBarOf(el).querySelector<HTMLElement>(`.${part}`)!.textContent;
const panelAction = (el: PplotMapElement, text: string) =>
  [...panelOf(el).querySelectorAll<HTMLButtonElement>("button.action")].find(
    (button) => button.textContent === text,
  )!;
/** Chooses an entry of a menu of the reach bar the way a reader does. */
function chooseReach(el: PplotMapElement, menu: number, value: string) {
  const select = reachBarOf(el).querySelectorAll("select")[menu]!;
  select.value = value;
  select.dispatchEvent(new Event("change"));
}

test("the panel asks what an item reaches, and the bar narrows the question", async () => {
  const el = await ready(chainMap());
  const views = listen("view-change");
  expect(reachBarOf(el).hidden).toBe(true);
  el.select("b");
  const ask = panelAction(el, "Show what it reaches");
  expect(ask.getAttribute("aria-pressed")).toBe("false");
  ask.click();
  // b leads to c and d, and a leads to b. The card e only shares c with them.
  expect(el.reach).toEqual({ node: "b" });
  expect(reachBarOf(el).hidden).toBe(false);
  expect(reachText(el, "what")).toBe("b");
  expect(reachText(el, "count")).toBe("3 items, 3 links");
  expect(ask.getAttribute("aria-pressed")).toBe("true");
  await nextFrame();
  expect(views.at(-1)!.detail.view.reach).toEqual({ node: "b" });

  chooseReach(el, 0, "downstream");
  expect(el.reach).toEqual({ node: "b", direction: "downstream" });
  expect(reachText(el, "count")).toBe("2 items, 2 links");
  chooseReach(el, 1, "1");
  expect(el.reach).toEqual({ node: "b", direction: "downstream", depth: 1 });
  expect(reachText(el, "count")).toBe("1 item, 1 link");
  chooseReach(el, 0, "upstream");
  chooseReach(el, 1, "0");
  expect(reachText(el, "count")).toBe("1 item, 1 link");

  // The question is part of a saved view.
  const saved = JSON.parse(JSON.stringify(el.getViewState()));
  expect(saved.reach).toEqual({ node: "b", direction: "upstream" });
  const other = await ready(chainMap());
  other.setViewState(saved);
  expect(other.reach).toEqual({ node: "b", direction: "upstream" });
  other.setViewState({ ...saved, reach: null });
  expect(other.reach).toBeNull();

  // The same button ends the question, and so does the button of the bar.
  ask.click();
  expect(el.reach).toBeNull();
  expect(reachBarOf(el).hidden).toBe(true);
  expect(ask.getAttribute("aria-pressed")).toBe("false");
  ask.click();
  reachBarOf(el).querySelector("button")!.click();
  expect(el.reach).toBeNull();
});

test("the arrows of a question are drawn when no arrows are, and the rest stays away", async () => {
  const el = await ready(chainMap());
  expect(await curveCount(el)).toBe(4);
  el.setFilters({ arrows: "none" });
  expect(await curveCount(el)).toBe(0);
  expect(el.showReach({ node: "d", direction: "upstream" })).toBe(true);
  // Everything leads to d.
  expect(await curveCount(el)).toBe(4);
  expect(el.showReach({ node: "e" })).toBe(true);
  expect(await curveCount(el)).toBe(2);
  el.hideReach();
  expect(await curveCount(el)).toBe(0);
  // A node that the map does not have is no question.
  expect(el.showReach({ node: "nowhere" })).toBe(false);
  expect(el.showReach({ node: "a", to: "nowhere" })).toBe(false);
  expect(el.reach).toBeNull();
});

test("the key I asks for the selected item, and Escape ends the question before the selection", async () => {
  const el = await ready(chainMap());
  el.select("c");
  hotkey(el, "i");
  expect(el.reach).toEqual({ node: "c" });
  expect(reachText(el, "count")).toBe("4 items, 4 links");
  hotkey(el, "Escape");
  expect(el.reach).toBeNull();
  expect(el.selected).toBe("c");
  hotkey(el, "Escape");
  expect(el.selected).toBeNull();
  // The key asks again for the same item to end the question.
  el.select("a");
  hotkey(el, "I");
  hotkey(el, "I");
  expect(el.reach).toBeNull();
  // A map without links has nothing to ask.
  const plain = await ready({ version: 1, nodes: [n("x"), n("y")] });
  plain.select("x");
  expect(panelOf(plain).querySelector("button.action")).toBeNull();
  hotkey(plain, "i");
  expect(plain.reach).toBeNull();
});

test("a path: the panel starts it, the next chosen item is its other end", async () => {
  const el = await ready();
  el.select("a/c");
  panelAction(el, "Find a path to…").click();
  expect(reachBarOf(el).hidden).toBe(false);
  expect(reachText(el, "what")).toBe(
    "Path from c: choose the item at the other end, on the map or in the search. Esc cancels.",
  );
  expect(el.reach).toBeNull();
  // A click on a card is now the choice of the end, not a selection.
  click(el, ...centreOf("e"));
  expect(el.selected).toBe("a/c");
  expect(el.reach).toEqual({ node: "a/c", to: "e" });
  expect(reachText(el, "what")).toBe("Path from c to e: 1 link.");
  expect(reachBarOf(el).querySelector("select")!.hidden).toBe(true);
  // The next click selects again.
  await nextFrame();
  click(el, ...centreOf("e"));
  expect(el.selected).toBe("e");
  hotkey(el, "Escape");
  expect(el.reach).toBeNull();
});

test("a path can be chosen in the search, runs either way, and says when there is none", async () => {
  const el = await ready(chainMap());
  el.select("a");
  hotkey(el, "t");
  const input = el.shadowRoot!.querySelector<HTMLInputElement>("[part=search] input")!;
  input.value = "d";
  input.dispatchEvent(new Event("input"));
  el.shadowRoot!.querySelector<HTMLButtonElement>("[part=search] button")!.click();
  expect(el.reach).toEqual({ node: "a", to: "d" });
  expect(el.selected).toBe("a");
  expect(reachText(el, "what")).toBe("Path from a to d: 3 links.");
  // The arrows of the path carry their numbers.
  await nextFrame();
  const texts = () =>
    contextOf(el)
      .calls.filter((c) => c.op === "fillText")
      .map((c) => String(c.args[0]));
  expect(texts()).toEqual(expect.arrayContaining(["1", "2", "3"]));

  // Against the links: the path is told the way it runs.
  expect(el.showReach({ node: "d", to: "e" })).toBe(true);
  expect(reachText(el, "what")).toBe("Path from e to d: 2 links.");
  // No way between the two in either direction.
  expect(el.showReach({ node: "a", to: "e" })).toBe(true);
  expect(reachText(el, "what")).toBe("No path between a and e.");
  expect(el.getViewState()!.reach).toEqual({ node: "a", to: "e" });

  // Escape while choosing ends only the choosing.
  hotkey(el, "t");
  expect(reachText(el, "what")).toContain("choose the item at the other end");
  hotkey(el, "Escape");
  expect(reachText(el, "what")).toBe("No path between a and e.");
  hotkey(el, "Escape");
  expect(el.reach).toBeNull();
});

test("a perspective asks its question, and one without a question ends it", async () => {
  const el = await ready(chainMap());
  choose(el, "impact");
  expect(el.reach).toEqual({ node: "c", direction: "upstream" });
  expect(reachText(el, "count")).toBe("3 items, 3 links");
  choose(el, "way");
  expect(el.reach).toEqual({ node: "a", to: "d" });
  choose(el, "map");
  expect(el.reach).toBeNull();
  // New data ends the question.
  el.showReach({ node: "a" });
  el.data = chainMap();
  expect(el.reach).toBeNull();
  expect(reachBarOf(el).hidden).toBe(true);
});

// ---- The matrix view --------------------------------------------------------------

/** A shop of three parts that are linked with each other, and a client outside it. */
function matrixMap(): CompiledMap {
  return {
    version: 1,
    nodes: [
      n("s", { label: "Shop" }),
      n("s/web"),
      n("s/api"),
      n("s/api/routes"),
      n("s/api/model"),
      n("s/worker"),
      n("client"),
    ],
    links: [
      { from: "s/web", to: "s/api" },
      { from: "s/api", to: "s/worker" },
      { from: "s/worker", to: "s/api/model" },
      { from: "s/api/routes", to: "s/api/model" },
      { from: "client", to: "s/web" },
    ],
    perspectives: [
      { id: "grid", label: "As a matrix", matrix: "s" },
      { id: "map", label: "The map" },
    ],
  };
}

const matrixOf = (el: PplotMapElement) =>
  el.shadowRoot!.querySelector<HTMLElement>("[part=matrix]")!;
const matrixCell = (el: PplotMapElement, title: string) =>
  [...matrixOf(el).querySelectorAll<SVGGElement>("g.cell.filled")].find((g) =>
    g.querySelector("title")!.textContent!.startsWith(title),
  )!;

test("the panel of a container with linked children opens its matrix, and the view goes back", async () => {
  const el = await ready(matrixMap());
  const views = listen("view-change");
  // A card without children does not offer the matrix.
  el.select("client");
  expect(panelAction(el, "Show as a matrix")).toBeUndefined();
  el.select("s");
  expect(el.matrixOpen).toBe(false);
  panelAction(el, "Show as a matrix").click();
  expect(el.matrixOpen).toBe(true);
  expect(matrixOf(el).querySelector("h2")!.textContent).toBe("Shop");
  expect(
    [...matrixOf(el).querySelectorAll("text.name.row")].map((name) => name.textContent),
  ).toEqual(["web", "api", "worker", "outside"]);
  expect(matrixOf(el).querySelector(".hint")!.textContent).toContain(
    "3 items, 3 links between them. 1 group of items leads to each other",
  );
  await nextFrame();
  expect(views.at(-1)!.detail.view.matrix).toBe("s");
  // The picture as a file.
  expect(el.exportMatrix()).toContain("<svg");
  matrixOf(el).querySelector<HTMLButtonElement>("button.back")!.click();
  expect(el.matrixOpen).toBe(false);
  expect(el.getViewState()!.matrix).toBeUndefined();
  expect(el.exportMatrix()).toBeNull();
});

test("the key X opens the matrix of the container around the selection, and only one picture is open", async () => {
  // On a map without links the key does nothing.
  const plain = await ready({ version: 1, nodes: [n("x"), n("x/y"), n("x/z")] });
  hotkey(plain, "x");
  expect(plain.matrixOpen).toBe(false);
  const el = await ready({
    ...matrixMap(),
    nodes: [
      n("s", { label: "Shop", layout: { lanes: ["Front", "Back"] } }),
      n("s/web", { lane: "Front" }),
      n("s/api", { lane: "Back" }),
      n("s/api/routes"),
      n("s/api/model"),
      n("s/worker", { lane: "Back" }),
      n("client"),
    ],
  });
  // Inside the api, the nearest container with linked children is the api itself.
  el.select("s/api/model");
  hotkey(el, "x");
  expect(matrixOf(el).querySelector("h2")!.textContent).toBe("api");
  hotkey(el, "X");
  expect(el.matrixOpen).toBe(false);
  el.select("s/worker");
  hotkey(el, "x");
  expect(matrixOf(el).querySelector("h2")!.textContent).toBe("Shop");
  // The paths view takes the place of the matrix, and the matrix the place of the paths.
  expect(el.showPaths("s")).toBe(true);
  expect(el.matrixOpen).toBe(false);
  expect(el.showMatrix("s")).toBe(true);
  expect(el.pathsOpen).toBe(false);
  // While the picture covers the map, the keys of the map do nothing; Escape closes it.
  const before = el.getViewState();
  hotkey(el, "+");
  expect(el.getViewState()).toEqual(before);
  matrixOf(el).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  expect(el.matrixOpen).toBe(false);
  expect(el.showMatrix("client")).toBe(false);
  expect(el.showMatrix("nowhere")).toBe(false);
});

test("a square of the matrix leads to its arrow on the map, and a name to its item", async () => {
  const el = await ready(matrixMap());
  const links = listen("link-select");
  const nodes = listen("node-select");
  el.showMatrix("s");
  matrixCell(el, "web to api").dispatchEvent(new Event("click"));
  expect(el.matrixOpen).toBe(false);
  expect(links.at(-1)!.detail).toMatchObject({ from: "s/web", to: "s/api" });
  el.showMatrix("s");
  matrixOf(el).querySelectorAll("text.name.row")[2]!.dispatchEvent(new Event("click"));
  expect(el.matrixOpen).toBe(false);
  expect(el.selected).toBe("s/worker");
  expect(nodes.at(-1)!.detail.id).toBe("s/worker");
});

test("a perspective and a saved view open the matrix", async () => {
  const el = await ready(matrixMap());
  choose(el, "grid");
  expect(el.matrixOpen).toBe(true);
  const saved = JSON.parse(JSON.stringify(el.getViewState()));
  expect(saved.matrix).toBe("s");
  choose(el, "map");
  expect(el.matrixOpen).toBe(false);
  el.setViewState(saved);
  expect(el.matrixOpen).toBe(true);
  el.setViewState({ ...saved, matrix: null });
  expect(el.matrixOpen).toBe(false);
  // New data closes the picture.
  el.showMatrix("s");
  el.data = matrixMap();
  expect(el.matrixOpen).toBe(false);
});

// ---- Rules ------------------------------------------------------------------------

/** Three services and a database, with two rules that links break and one that holds. */
function rulesMap(): CompiledMap {
  return {
    version: 1,
    nodes: [
      n("web", { kind: "service" }),
      n("api", { kind: "service" }),
      n("jobs", { kind: "service" }),
      n("db", { kind: "database" }),
    ],
    links: [
      { from: "web", to: "api", kind: "calls" },
      { from: "api", to: "db", kind: "writes" },
      { from: "web", to: "db", kind: "reads" },
      { from: "jobs", to: "db", kind: "writes" },
    ],
    rules: [
      {
        id: "api-owns-db",
        description: "Only the api uses the database.",
        deny: { from: { not: { id: "api" } }, to: { kind: "database" } },
      },
      { id: "no-reads", deny: { link: "reads" } },
      { id: "no-deletes", deny: { link: "deletes" } },
      { id: "odd", deny: {} },
    ],
    perspectives: [
      { id: "breaks", label: "What breaks the rules", rules: ["api-owns-db"] },
      { id: "map", label: "The map" },
    ],
  };
}

const ruleChips = (el: PplotMapElement) =>
  [...legendOf(el).querySelectorAll<HTMLButtonElement>("button.chip")].filter(
    (button) => button.classList.contains("broken") || button.classList.contains("holds"),
  );

test("the map key lists the rules with the number of links that break each", async () => {
  const el = await ready(rulesMap());
  const filters = listen("filter-change");
  openLegend(el);
  // The rule that cannot be used is left out.
  expect(ruleChips(el).map((button) => button.textContent)).toEqual([
    "api-owns-db2",
    "no-reads1",
    "no-deletes0",
  ]);
  const [owns, , holds] = ruleChips(el);
  expect(owns!.title).toBe("Only the api uses the database. Broken by 2 link(s).");
  expect(holds!.disabled).toBe(true);
  expect(holds!.title).toBe("No link breaks it.");
  // Choosing a rule marks its links: with processes only, just those arrows are drawn.
  el.setFilters({ arrows: "processes" });
  expect(await curveCount(el)).toBe(0);
  ruleChips(el)[0]!.click();
  expect(el.getFilters().rules).toEqual(["api-owns-db"]);
  expect(filters.at(-1)!.detail.rules).toEqual(["api-owns-db"]);
  expect(ruleChips(el)[0]!.getAttribute("aria-pressed")).toBe("true");
  expect(await curveCount(el)).toBe(2);
  ruleChips(el)[1]!.click();
  expect(el.getFilters().rules).toEqual(["api-owns-db", "no-reads"]);
  expect(await curveCount(el)).toBe(2);
  // The chosen rules are part of a saved view.
  const saved = JSON.parse(JSON.stringify(el.getViewState()));
  expect(saved.rules).toEqual(["api-owns-db", "no-reads"]);
  chip(el, "Show everything").click();
  expect(el.getFilters().rules).toEqual([]);
  el.setViewState(saved);
  expect(el.getFilters().rules).toEqual(["api-owns-db", "no-reads"]);
});

test("only a rule that some link breaks can be in focus, and other filters keep the rules", async () => {
  const el = await ready(rulesMap());
  el.setFilters({ rules: ["no-deletes", "gone", "no-reads"] });
  expect(el.getFilters().rules).toEqual(["no-reads"]);
  el.setFilters({ tags: [] });
  expect(el.getFilters().rules).toEqual(["no-reads"]);
  el.setFilters({ rules: [] });
  expect(el.getFilters().rules).toEqual([]);
  // A map without rules has no section for them.
  const plain = await ready(filterMap());
  openLegend(plain);
  expect([...legendOf(plain).querySelectorAll("h3")].map((h) => h.textContent)).not.toContain(
    "Rules",
  );
});

test("the panel of an arrow says which rule its link breaks", async () => {
  // Only the link from the web page to the database, so that the map has one arrow.
  const map = rulesMap();
  map.links = [map.links![2]!];
  const el = await ready(map);
  const [x, y] = await arrowPoint(el);
  click(el, x, y);
  const lines = [...panelOf(el).querySelectorAll(".broken")].map((line) => line.textContent);
  expect(lines).toEqual([
    "Breaks the rule: Only the api uses the database.",
    "Breaks the rule: no-reads",
  ]);
});

test("a perspective puts rules in focus, and one without rules clears them", async () => {
  const el = await ready(rulesMap());
  choose(el, "breaks");
  expect(el.getFilters().rules).toEqual(["api-owns-db"]);
  choose(el, "map");
  expect(el.getFilters().rules).toEqual([]);
  // New data forgets the rules in focus.
  el.setFilters({ rules: ["no-reads"] });
  el.data = rulesMap();
  expect(el.getFilters().rules).toEqual([]);
});

// ---- Steps through the perspectives -----------------------------------------------

const captionOf = (el: PplotMapElement) =>
  el.shadowRoot!.querySelector<HTMLElement>("[part=caption]")!;
const stepButtons = (el: PplotMapElement) => [
  ...menuBoxOf(el).querySelectorAll<HTMLButtonElement>("button"),
];

test("the keys . and , and the buttons beside the menu step through the perspectives", async () => {
  const el = await ready(perspectiveMap());
  const ids = el.perspectives.map((perspective) => perspective.id);
  const changes = listen("perspective-change");
  const [previous, next] = stepButtons(el);
  expect(captionOf(el).hidden).toBe(true);
  // From no perspective, the next one is the first.
  hotkey(el, ".");
  expect(el.perspective).toBe(ids[0]!);
  expect(previous!.disabled).toBe(true);
  expect(next!.disabled).toBe(false);
  next!.click();
  expect(el.perspective).toBe(ids[1]!);
  expect(changes.at(-1)!.detail.perspective).toBe(ids[1]!);
  hotkey(el, ",");
  expect(el.perspective).toBe(ids[0]!);
  // At the first one, a step back does nothing.
  hotkey(el, ",");
  expect(el.perspective).toBe(ids[0]!);
  // To the last one: the step forward ends there.
  for (let i = 0; i < ids.length + 2; i++) hotkey(el, ".");
  expect(el.perspective).toBe(ids.at(-1)!);
  expect(next!.disabled).toBe(true);
  // From no perspective, the previous one is the last.
  choose(el, "");
  expect(el.perspective).toBeNull();
  expect(next!.disabled).toBe(false);
  previous!.click();
  expect(el.perspective).toBe(ids.at(-1)!);
});

test("the caption says the place of the perspective and what it shows", async () => {
  const map = perspectiveMap();
  map.perspectives = [
    { id: "one", label: "One", description: "The <b>first</b> view." },
    { id: "two", label: "Two" },
  ];
  const el = await ready(map);
  hotkey(el, ".");
  expect(captionOf(el).hidden).toBe(false);
  expect(captionOf(el).textContent).toBe("1 of 2The <b>first</b> view.");
  // A description from the map is text, never markup.
  expect(captionOf(el).querySelector("b")).toBeNull();
  // A perspective without a description has no caption.
  hotkey(el, ".");
  expect(captionOf(el).hidden).toBe(true);
  // A filter set by hand ends the perspective, and its caption.
  hotkey(el, ",");
  el.setFilters({ tags: [] });
  expect(captionOf(el).hidden).toBe(true);
});
