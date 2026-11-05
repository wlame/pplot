/**
 * Gesture arithmetic: turns raw wheel and pointer numbers into "pan by" and "zoom by".
 * Nothing here touches the DOM, so it is tested with plain numbers.
 */

/** Pointer movement below this many pixels is a click, not a drag. */
export const CLICK_SLOP_PX = 4;

/** Limit of the zoom exponent for one wheel event: one event zooms by at most 2^0.5. */
export const WHEEL_STEP_CAP = 0.5;

/** Exponent per unit of wheel delta, by the event's `deltaMode` (0 pixels, 1 lines, 2 pages). */
const WHEEL_UNIT_BY_MODE: Readonly<Record<number, number>> = { 0: 0.002, 1: 0.05, 2: 1 };

/** A trackpad pinch arrives as a wheel event with `ctrlKey` and small deltas; it is amplified. */
const PINCH_GAIN = 10;

/**
 * Zoom factor for one wheel event. Above 1 zooms in, below 1 zooms out.
 * Scrolling up (negative deltaY) zooms in. The step is exponential, so the same wheel
 * movement always multiplies the scale by the same amount, at any zoom level.
 */
export function wheelZoomFactor(deltaY: number, deltaMode: number, ctrlKey: boolean): number {
  if (!Number.isFinite(deltaY)) return 1;
  const unit = WHEEL_UNIT_BY_MODE[deltaMode] ?? WHEEL_UNIT_BY_MODE[0]!;
  const exponent = -deltaY * unit * (ctrlKey ? PINCH_GAIN : 1);
  return 2 ** Math.min(WHEEL_STEP_CAP, Math.max(-WHEEL_STEP_CAP, exponent));
}

/** What a pointer movement means. A zoom also carries the movement of the pinch centre. */
export type GestureOutput =
  | { kind: "pan"; dx: number; dy: number }
  | { kind: "zoom"; factor: number; px: number; py: number; dx: number; dy: number };

interface TrackedPointer {
  x: number;
  y: number;
  /** Where the pointer went down, to measure the click threshold. */
  startX: number;
  startY: number;
  /** True once the pointer has moved far enough to count as a drag. */
  dragging: boolean;
}

/**
 * Tracks up to two pointers (mouse, pen or fingers).
 * One pointer pans once it has moved past the click threshold. Two pointers pinch: the
 * distance between them gives the zoom factor, and their midpoint gives the fixed point.
 */
export class PointerTracker {
  // `#name` is a private field: it cannot be read or changed from outside the class.
  #pointers = new Map<number, TrackedPointer>();

  /** Number of pointers currently down. */
  get activeCount(): number {
    return this.#pointers.size;
  }

  down(id: number, x: number, y: number): void {
    if (this.#pointers.size >= 2 && !this.#pointers.has(id)) return; // A third finger is ignored.
    this.#pointers.set(id, { x, y, startX: x, startY: y, dragging: false });
    // With a second pointer down, neither of them can end as a click.
    if (this.#pointers.size === 2) for (const p of this.#pointers.values()) p.dragging = true;
  }

  move(id: number, x: number, y: number): GestureOutput | null {
    const pointer = this.#pointers.get(id);
    if (!pointer) return null;

    if (this.#pointers.size === 2) {
      const other = [...this.#pointers.entries()].find(([otherId]) => otherId !== id)![1];
      const oldDistance = Math.hypot(pointer.x - other.x, pointer.y - other.y);
      const oldMidX = (pointer.x + other.x) / 2;
      const oldMidY = (pointer.y + other.y) / 2;
      pointer.x = x;
      pointer.y = y;
      const newDistance = Math.hypot(x - other.x, y - other.y);
      const midX = (x + other.x) / 2;
      const midY = (y + other.y) / 2;
      const factor = oldDistance > 0 && newDistance > 0 ? newDistance / oldDistance : 1;
      return { kind: "zoom", factor, px: midX, py: midY, dx: midX - oldMidX, dy: midY - oldMidY };
    }

    if (!pointer.dragging) {
      const travelled = Math.hypot(x - pointer.startX, y - pointer.startY);
      if (travelled < CLICK_SLOP_PX) return null;
      pointer.dragging = true;
      // The first pan reports the whole movement since the pointer went down, so the map
      // does not lag behind the pointer by the threshold.
      const first: GestureOutput = { kind: "pan", dx: x - pointer.startX, dy: y - pointer.startY };
      pointer.x = x;
      pointer.y = y;
      return first;
    }
    const output: GestureOutput = { kind: "pan", dx: x - pointer.x, dy: y - pointer.y };
    pointer.x = x;
    pointer.y = y;
    return output;
  }

  /** Call when a pointer is lifted. `wasClick` is true when it never became a drag. */
  up(id: number): { wasClick: boolean } {
    const pointer = this.#pointers.get(id);
    this.#pointers.delete(id);
    return { wasClick: pointer !== undefined && !pointer.dragging };
  }

  /** Call when the browser takes a pointer away (for example a system gesture). */
  cancel(id: number): void {
    this.#pointers.delete(id);
  }
}
