/**
 * Canvas sizing. A canvas has two sizes: its size on the page in CSS pixels, and the number
 * of real pixels in its bitmap. For a sharp picture the bitmap must match the screen's
 * device pixels exactly, also after a resize or a move to another display.
 */

/** Called with the canvas's size in CSS pixels and the device pixels per CSS pixel. */
export type SurfaceChange = (cssWidth: number, cssHeight: number, dpr: number) => void;

/**
 * Watches the canvas size and the device pixel ratio, keeps the bitmap size in step, and
 * reports every change. Returns a function that stops watching.
 */
export function observeSurface(canvas: HTMLCanvasElement, onChange: SurfaceChange): () => void {
  let lastKey = "";

  const apply = (
    cssWidth: number,
    cssHeight: number,
    deviceWidth: number,
    deviceHeight: number,
  ) => {
    const dpr = cssWidth > 0 ? deviceWidth / cssWidth : globalThis.devicePixelRatio || 1;
    const key = `${cssWidth}x${cssHeight}@${deviceWidth}x${deviceHeight}`;
    if (key === lastKey) return;
    lastKey = key;
    // Setting width or height clears the bitmap, so only do it on a real change.
    if (canvas.width !== deviceWidth) canvas.width = deviceWidth;
    if (canvas.height !== deviceHeight) canvas.height = deviceHeight;
    onChange(cssWidth, cssHeight, dpr);
  };

  const observer = new ResizeObserver((entries) => {
    const entry = entries[entries.length - 1];
    if (!entry) return;
    const cssWidth = entry.contentRect.width;
    const cssHeight = entry.contentRect.height;
    // The exact size in device pixels, where the browser reports it. The fallback multiplies
    // and rounds, which can be one pixel off at fractional zoom levels.
    const exact = entry.devicePixelContentBoxSize?.[0];
    const ratio = globalThis.devicePixelRatio || 1;
    apply(
      cssWidth,
      cssHeight,
      exact ? exact.inlineSize : Math.round(cssWidth * ratio),
      exact ? exact.blockSize : Math.round(cssHeight * ratio),
    );
  });
  try {
    observer.observe(canvas, { box: "device-pixel-content-box" });
  } catch {
    observer.observe(canvas); // Browsers without device-pixel-content-box.
  }

  // The pixel ratio changes when the window moves to another display or the page is zoomed.
  // A media query matches one exact ratio, so it is created again after each change.
  let stopRatioWatch = () => {};
  const watchRatio = () => {
    const ratio = globalThis.devicePixelRatio || 1;
    const query = globalThis.matchMedia?.(`(resolution: ${ratio}dppx)`);
    if (!query) return;
    const onRatioChange = () => {
      stopRatioWatch();
      const rect = canvas.getBoundingClientRect();
      const next = globalThis.devicePixelRatio || 1;
      apply(rect.width, rect.height, Math.round(rect.width * next), Math.round(rect.height * next));
      watchRatio();
    };
    query.addEventListener("change", onRatioChange);
    stopRatioWatch = () => query.removeEventListener("change", onRatioChange);
  };
  watchRatio();

  return () => {
    observer.disconnect();
    stopRatioWatch();
  };
}
