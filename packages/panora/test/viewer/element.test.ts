import { afterEach, expect, test } from "bun:test";
import "../../src/define";
import type { CompiledMap, Problem } from "../../src/core/types";
import type { PanoraMapElement } from "../../src/viewer/element";
import { n, shopMap } from "../fixtures";
import { contextOf, observersFor, triggerResize } from "../setup-dom";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  document.body.replaceChildren();
});

const make = () => document.body.appendChild(document.createElement("panora-map"));
const statusText = (el: PanoraMapElement) =>
  el.shadowRoot!.querySelector("[part=status]")!.textContent;
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const drewText = (el: PanoraMapElement) => contextOf(el).calls.some((c) => c.op === "fillText");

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
  const el = document.createElement("panora-map");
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
  const el = document.createElement("panora-map");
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
