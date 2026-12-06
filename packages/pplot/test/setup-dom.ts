/**
 * Test setup, loaded before every test file: provides a simulated DOM, a recording canvas
 * context, and a controllable ResizeObserver.
 */
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { type FakeContext, fakeContext } from "./viewer/fake-context";

// The simulated DOM replaces the network globals with its own versions. Keep the runtime's
// real ones, so that tests can use fetch and Response as usual.
const native = {
  fetch: globalThis.fetch,
  Response: globalThis.Response,
  Request: globalThis.Request,
  Headers: globalThis.Headers,
  AbortController: globalThis.AbortController,
  AbortSignal: globalThis.AbortSignal,
};
GlobalRegistrator.register();
Object.assign(globalThis, native);

// One fake context per canvas, created on first use.
const contexts = new WeakMap<object, FakeContext>();
HTMLCanvasElement.prototype.getContext = function getContext(this: HTMLCanvasElement) {
  let context = contexts.get(this);
  if (!context) {
    context = fakeContext();
    contexts.set(this, context);
  }
  return context;
} as unknown as HTMLCanvasElement["getContext"];

/** A ResizeObserver that does nothing by itself; tests trigger it with {@link triggerResize}. */
class StubResizeObserver {
  static active = new Set<StubResizeObserver>();
  targets = new Set<Element>();
  constructor(readonly callback: ResizeObserverCallback) {}
  observe(target: Element): void {
    this.targets.add(target);
    StubResizeObserver.active.add(this);
  }
  unobserve(target: Element): void {
    this.targets.delete(target);
  }
  disconnect(): void {
    this.targets.clear();
    StubResizeObserver.active.delete(this);
  }
}
globalThis.ResizeObserver = StubResizeObserver as unknown as typeof ResizeObserver;

function canvasOf(element: Element): HTMLCanvasElement {
  return element.shadowRoot!.querySelector("canvas")!;
}

/** The fake context of an element's canvas. */
export function contextOf(element: Element): FakeContext {
  return canvasOf(element).getContext("2d") as unknown as FakeContext;
}

/** The observers still watching an element's canvas. */
export function observersFor(element: Element): StubResizeObserver[] {
  const canvas = canvasOf(element);
  return [...StubResizeObserver.active].filter((observer) => observer.targets.has(canvas));
}

/** Reports a new size (in CSS pixels, device pixel ratio 1) to an element's canvas observers. */
export function triggerResize(element: Element, width: number, height: number): void {
  const canvas = canvasOf(element);
  for (const observer of observersFor(element)) {
    const entry = {
      target: canvas,
      contentRect: { width, height },
    } as unknown as ResizeObserverEntry;
    observer.callback([entry], observer as unknown as ResizeObserver);
  }
}
