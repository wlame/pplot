/**
 * The <panora-map> custom element: owns the canvas, the map data, the camera and the frame
 * loop, and connects them to the page.
 */
import {
  applyPan,
  applyZoom,
  type Camera,
  fitNode,
  initialCamera,
  type Viewport,
} from "../core/camera";
import { resolveKinds } from "../core/kinds";
import { type LayoutTable, resolveLayout } from "../core/layout/compute";
import { buildIndex, type MapIndex, ROOT } from "../core/tree";
import type { CompiledMap, Problem, ResolvedKind } from "../core/types";
import { validateMap } from "../core/validate";
import { attachInput } from "./input";
import { type Ctx2D, drawFrame } from "./render";
import { observeSurface } from "./surface";
import { DARK_THEME, LIGHT_THEME, type Theme } from "./theme";

/** What the element is currently showing. */
export type MapStatus = "empty" | "loading" | "ready" | "error";

/** Detail of the `data-error` event. */
export interface DataErrorDetail {
  problems: Problem[];
}

/** Everything derived from one valid map. Rebuilt on every data load. */
interface Scene {
  index: MapIndex;
  layout: LayoutTable;
  kinds: Map<string, ResolvedKind>;
}

const STATUS_TEXT: Readonly<Record<Exclude<MapStatus, "ready">, string>> = {
  empty: "No map data.",
  loading: "Loading map…",
  error: "This map could not be loaded.",
};

const STYLE = `
:host { display: block; position: relative; block-size: 480px; overflow: hidden; }
:host([hidden]) { display: none; }
canvas { position: absolute; inset: 0; inline-size: 100%; block-size: 100%; touch-action: none; cursor: grab; }
[part="status"] {
  position: absolute; inset: 0; display: grid; place-items: center; padding: 16px;
  text-align: center; font: 14px/1.4 system-ui, sans-serif; color: #5F5E5A; pointer-events: none;
}
[part="status"][hidden] { display: none; }
@media (prefers-color-scheme: dark) { [part="status"] { color: #A8A69D; } }
`;

/**
 * Outside a browser (for example during server-side rendering) there is no HTMLElement.
 * Falling back to an empty class lets this module be imported there without an error.
 */
const BaseElement: typeof HTMLElement =
  globalThis.HTMLElement ?? (class {} as unknown as typeof HTMLElement);

/**
 * A zoomable map of nested cards.
 *
 * @example
 *   <panora-map src="map.json"></panora-map>
 *
 * @example
 *   const map = document.querySelector("panora-map");
 *   map.data = { version: 1, nodes: [{ id: "a" }, { id: "a/b", parentId: "a" }] };
 *   map.addEventListener("data-error", (event) => console.log(event.detail.problems));
 *
 * Fires `data-error` (bubbling, crossing shadow boundaries) when data cannot be used.
 */
export class PanoraMapElement extends BaseElement {
  /** The attributes whose changes the browser reports to `attributeChangedCallback`. */
  static observedAttributes = ["src"];

  // `#name` fields are private to this class.
  #canvas: HTMLCanvasElement;
  #statusElement: HTMLElement;
  #context: Ctx2D | null = null;

  #status: MapStatus = "empty";
  #map: CompiledMap | null = null;
  #scene: Scene | null = null;
  #camera: Camera = initialCamera();
  #viewport: Viewport = { width: 0, height: 0 };
  #dpr = 1;
  #theme: Theme = LIGHT_THEME;
  #textWidths = new Map<string, number>();

  /** True when the map must be fitted as soon as the element has a size. */
  #fitPending = false;
  /** Handle of the scheduled animation frame, or 0 when none is scheduled. */
  #frameHandle = 0;
  /** Functions that undo what `connectedCallback` set up. */
  #disposers: Array<() => void> = [];
  /** Cancels the running `src` request. */
  #loadAbort: AbortController | null = null;
  /** Counts loads, so that a late response of an older load can be recognised and ignored. */
  #loadToken = 0;

  constructor() {
    super();
    const root = this.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = STYLE;
    this.#canvas = document.createElement("canvas");
    this.#statusElement = document.createElement("div");
    this.#statusElement.setAttribute("part", "status");
    this.#statusElement.setAttribute("role", "status");
    root.append(style, this.#canvas, this.#statusElement);
    this.#showStatus();
  }

  // ---- Public API ---------------------------------------------------------

  /** The map currently shown, whether it was assigned or loaded from `src`. Null when there is none. */
  get data(): CompiledMap | null {
    return this.#map;
  }

  /** Shows a map. The value is validated first; an unusable map fires `data-error`. */
  set data(value: CompiledMap | null) {
    this.#cancelLoad();
    this.#applyData(value);
  }

  /** URL of a compiled map to load. Mirrors the `src` attribute. */
  get src(): string | null {
    return this.getAttribute("src");
  }

  set src(value: string | null) {
    if (value === null || value === undefined) this.removeAttribute("src");
    else this.setAttribute("src", String(value));
  }

  get status(): MapStatus {
    return this.#status;
  }

  /** Shows the whole map. Resolves when the view has been set. */
  fit(): Promise<void> {
    this.#fit();
    return Promise.resolve();
  }

  /** Zooms about the centre of the view. A factor above 1 zooms in. */
  zoomBy(factor: number): Promise<void> {
    this.#zoom(this.#viewport.width / 2, this.#viewport.height / 2, factor);
    return Promise.resolve();
  }

  // ---- Lifecycle, called by the browser -----------------------------------

  connectedCallback(): void {
    // A page may set `data` or `src` before this class is registered. Such a value sits on
    // the element as a plain property and hides the accessor above. Move it through the accessor.
    this.#upgradeProperty("data");
    this.#upgradeProperty("src");

    this.#context = this.#canvas.getContext("2d") as Ctx2D | null;
    this.#disposers.push(
      observeSurface(this.#canvas, (width, height, dpr) => this.#resize(width, height, dpr)),
      attachInput(this.#canvas, {
        zoom: (px, py, factor) => this.#zoom(px, py, factor),
        pan: (dx, dy) => this.#pan(dx, dy),
      }),
      this.#watchColorScheme(),
    );

    const src = this.getAttribute("src");
    if (src !== null && this.#map === null && this.#status !== "loading") this.#load(src);
    this.#schedule();
  }

  disconnectedCallback(): void {
    for (const dispose of this.#disposers) dispose();
    this.#disposers = [];
    if (this.#frameHandle !== 0) cancelAnimationFrame(this.#frameHandle);
    this.#frameHandle = 0;
    this.#cancelLoad();
  }

  attributeChangedCallback(name: string, oldValue: string | null, newValue: string | null): void {
    if (name !== "src" || oldValue === newValue) return;
    if (newValue === null) this.#cancelLoad();
    else if (this.isConnected) this.#load(newValue);
  }

  // ---- Data ----------------------------------------------------------------

  #upgradeProperty(name: "data" | "src"): void {
    if (!Object.hasOwn(this, name)) return;
    const value = (this as unknown as Record<string, unknown>)[name];
    delete (this as unknown as Record<string, unknown>)[name];
    (this as unknown as Record<string, unknown>)[name] = value;
  }

  #applyData(value: unknown): void {
    this.#textWidths.clear();
    if (value === null || value === undefined) {
      this.#map = null;
      this.#scene = null;
      this.#setStatus("empty");
      this.#schedule();
      return;
    }
    const result = validateMap(value);
    if (!result.ok) {
      this.#fail(result.problems);
      return;
    }
    const index = buildIndex(result.map);
    const { kinds } = resolveKinds(result.map.kinds);
    const { layout, problems: layoutProblems } = resolveLayout(index, result.map);
    const warnings = [...result.problems, ...layoutProblems];
    if (warnings.length > 0) {
      console.warn(`panora-map: ${warnings.length} warning(s) in the map data.`, warnings);
    }
    this.#map = result.map;
    this.#scene = { index, layout, kinds };
    this.#setStatus("ready");
    this.#fit();
  }

  #fail(problems: Problem[]): void {
    this.#map = null;
    this.#scene = null;
    const first = problems.find((p) => p.severity === "error") ?? problems[0];
    this.#setStatus("error", first?.message);
    this.#schedule();
    const detail: DataErrorDetail = { problems };
    // `composed` lets the event leave the shadow DOM; `bubbles` lets ancestors listen.
    this.dispatchEvent(new CustomEvent("data-error", { bubbles: true, composed: true, detail }));
  }

  #cancelLoad(): void {
    this.#loadToken++;
    this.#loadAbort?.abort();
    this.#loadAbort = null;
    if (this.#status === "loading") this.#setStatus(this.#map ? "ready" : "empty");
  }

  async #load(url: string): Promise<void> {
    this.#cancelLoad();
    const token = this.#loadToken;
    const abort = new AbortController();
    this.#loadAbort = abort;
    this.#setStatus("loading");
    try {
      const response = await fetch(url, { signal: abort.signal });
      if (!response.ok) throw new Error(`the server answered ${response.status}`);
      const json: unknown = await response.json();
      if (token !== this.#loadToken) return; // A newer load or a data assignment took over.
      this.#loadAbort = null;
      this.#applyData(json);
    } catch (error) {
      if (token !== this.#loadToken) return;
      this.#loadAbort = null;
      const reason = error instanceof Error ? error.message : String(error);
      this.#fail([
        {
          severity: "error",
          code: "load-failed",
          message: `The map at "${url}" could not be read: ${reason}.`,
        },
      ]);
    }
  }

  // ---- Status --------------------------------------------------------------

  #setStatus(status: MapStatus, detail?: string): void {
    this.#status = status;
    this.#showStatus(detail);
  }

  #showStatus(detail?: string): void {
    const status = this.#status;
    this.#statusElement.hidden = status === "ready";
    if (status === "ready") {
      this.#statusElement.textContent = "";
      return;
    }
    // textContent, never innerHTML: the detail can contain text from untrusted map data.
    this.#statusElement.textContent = detail
      ? `${STATUS_TEXT[status]} ${detail}`
      : STATUS_TEXT[status];
  }

  // ---- View ----------------------------------------------------------------

  #hasSize(): boolean {
    return this.#viewport.width > 0 && this.#viewport.height > 0;
  }

  #fit(): void {
    if (!this.#scene || !this.#hasSize()) {
      this.#fitPending = true;
      return;
    }
    this.#fitPending = false;
    this.#camera = fitNode(this.#scene.index, this.#scene.layout, ROOT, this.#viewport);
    this.#schedule();
  }

  #zoom(px: number, py: number, factor: number): void {
    if (!this.#scene) return;
    const { index, layout } = this.#scene;
    this.#camera = applyZoom(this.#camera, index, layout, this.#viewport, px, py, factor);
    this.#schedule();
  }

  #pan(dx: number, dy: number): void {
    if (!this.#scene) return;
    const { index, layout } = this.#scene;
    this.#camera = applyPan(this.#camera, index, layout, this.#viewport, dx, dy);
    this.#schedule();
  }

  #resize(width: number, height: number, dpr: number): void {
    const old = this.#viewport;
    this.#viewport = { width, height };
    this.#dpr = dpr;
    if (this.#scene && this.#hasSize()) {
      const hadSize = old.width > 0 && old.height > 0;
      if (this.#fitPending || !hadSize) {
        this.#fit();
      } else {
        // Keep the centre of the view where it was.
        this.#pan((width - old.width) / 2, (height - old.height) / 2);
      }
    }
    this.#schedule();
  }

  #watchColorScheme(): () => void {
    const query = globalThis.matchMedia?.("(prefers-color-scheme: dark)");
    if (!query) return () => {};
    const update = () => {
      this.#theme = query.matches ? DARK_THEME : LIGHT_THEME;
      this.#schedule();
    };
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }

  // ---- Drawing -------------------------------------------------------------

  /** Asks for one redraw on the next animation frame. Several requests give one frame. */
  #schedule(): void {
    if (!this.isConnected || this.#frameHandle !== 0) return;
    this.#frameHandle = requestAnimationFrame(() => {
      this.#frameHandle = 0;
      this.#draw();
    });
  }

  #draw(): void {
    const ctx = this.#context;
    if (!ctx || !this.#hasSize()) return;
    if (!this.#scene) {
      ctx.setTransform(this.#dpr, 0, 0, this.#dpr, 0, 0);
      ctx.fillStyle = this.#theme.background;
      ctx.fillRect(0, 0, this.#viewport.width, this.#viewport.height);
      return;
    }
    drawFrame(
      ctx,
      {
        index: this.#scene.index,
        layout: this.#scene.layout,
        kinds: this.#scene.kinds,
        camera: this.#camera,
        viewport: this.#viewport,
        dpr: this.#dpr,
        theme: this.#theme,
      },
      this.#textWidths,
    );
  }
}
