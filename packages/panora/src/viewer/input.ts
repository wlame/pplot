/**
 * Input wiring: listens to wheel and pointer events on the canvas and reports pans and zooms.
 * The arithmetic lives in gestures.ts; this file only connects it to the DOM.
 */
import { PointerTracker, wheelZoomFactor } from "./gestures";

/** What the element does in response to input. Positions are relative to the canvas. */
export interface InputHandlers {
  zoom(px: number, py: number, factor: number): void;
  pan(dx: number, dy: number): void;
}

/**
 * Starts listening. Returns a function that removes every listener again.
 */
export function attachInput(canvas: HTMLCanvasElement, handlers: InputHandlers): () => void {
  const tracker = new PointerTracker();

  /** Position of an event relative to the canvas's top-left corner, in CSS pixels. */
  const local = (event: MouseEvent): [number, number] => {
    const rect = canvas.getBoundingClientRect();
    return [event.clientX - rect.left, event.clientY - rect.top];
  };

  const onWheel = (event: WheelEvent) => {
    // Without this the page behind the map would scroll or zoom.
    event.preventDefault();
    const [x, y] = local(event);
    handlers.zoom(x, y, wheelZoomFactor(event.deltaY, event.deltaMode, event.ctrlKey));
  };

  const onPointerDown = (event: PointerEvent) => {
    if (event.pointerType === "mouse" && event.button !== 0) return; // Left button only.
    const [x, y] = local(event);
    tracker.down(event.pointerId, x, y);
    // Capture: keep receiving this pointer's events even when it leaves the canvas.
    try {
      canvas.setPointerCapture?.(event.pointerId);
    } catch {
      // Capture can fail for a pointer that is already gone. Dragging still works inside the canvas.
    }
  };

  const onPointerMove = (event: PointerEvent) => {
    const [x, y] = local(event);
    const output = tracker.move(event.pointerId, x, y);
    if (!output) return;
    canvas.style.cursor = "grabbing";
    handlers.pan(output.dx, output.dy);
    if (output.kind === "zoom") handlers.zoom(output.px, output.py, output.factor);
  };

  const onPointerUp = (event: PointerEvent) => {
    tracker.up(event.pointerId);
    if (tracker.activeCount === 0) canvas.style.cursor = "";
  };

  const onPointerCancel = (event: PointerEvent) => {
    tracker.cancel(event.pointerId);
    if (tracker.activeCount === 0) canvas.style.cursor = "";
  };

  // `passive: false` is required to be allowed to call preventDefault on wheel events.
  canvas.addEventListener("wheel", onWheel, { passive: false });
  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerCancel);

  return () => {
    canvas.removeEventListener("wheel", onWheel);
    canvas.removeEventListener("pointerdown", onPointerDown);
    canvas.removeEventListener("pointermove", onPointerMove);
    canvas.removeEventListener("pointerup", onPointerUp);
    canvas.removeEventListener("pointercancel", onPointerCancel);
  };
}
