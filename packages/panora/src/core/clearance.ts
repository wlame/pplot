/**
 * Keeping things drawn on the canvas clear of the controls that lie over it.
 *
 * The search box, the breadcrumb line, the panels and the buttons cover parts of the view.
 * A label drawn under one of them cannot be read or clicked. The functions here move such a
 * label to the nearest free place along one direction, so that it stays where it belongs
 * (on its edge of the view) and only slides past the control.
 */

/** A rectangle on screen, in CSS pixels. */
export interface ScreenBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** True when two boxes share some area. Boxes that only touch do not overlap. */
export function overlaps(a: ScreenBox, b: ScreenBox): boolean {
  return (
    a.left < b.left + b.width &&
    b.left < a.left + a.width &&
    a.top < b.top + b.height &&
    b.top < a.top + a.height
  );
}

/**
 * Moves a box out from under the obstacles, along one direction only.
 *
 * The box keeps its place when it overlaps nothing. Otherwise it is moved to the nearest
 * place, beside one of the obstacles, that overlaps none of them and lies inside the
 * bounds. When there is no such place, the box keeps its place: it is better to show a
 * label partly covered than to move it far from what it names.
 *
 * @param axis "x" moves the box sideways (for a label on the top or the bottom edge), "y"
 *   moves it up or down (for a label on the left or the right edge).
 * @param bounds The size of the view. The box stays at least `margin` inside it.
 * @param margin The free space kept between the box and an obstacle or the border.
 */
export function moveClear(
  box: ScreenBox,
  obstacles: readonly ScreenBox[],
  axis: "x" | "y",
  bounds: { width: number; height: number },
  margin: number,
): ScreenBox {
  const blocked = (candidate: ScreenBox) =>
    obstacles.some((obstacle) => overlaps(candidate, obstacle));
  if (!blocked(box)) return box;
  const isX = axis === "x";
  const start = isX ? box.left : box.top;
  const size = isX ? box.width : box.height;
  const limit = (isX ? bounds.width : bounds.height) - size - margin;
  // The places beside each obstacle: just before its start and just after its end. A place
  // beside one obstacle may lie under another; the check below throws those out.
  const places = obstacles.flatMap((obstacle) => {
    const from = isX ? obstacle.left : obstacle.top;
    const length = isX ? obstacle.width : obstacle.height;
    return [from - size - margin, from + length + margin];
  });
  let best: ScreenBox | null = null;
  for (const place of places) {
    if (place < margin || place > limit) continue;
    const candidate = isX ? { ...box, left: place } : { ...box, top: place };
    if (blocked(candidate)) continue;
    const isNearer =
      best === null || Math.abs(place - start) < Math.abs((isX ? best.left : best.top) - start);
    if (isNearer) best = candidate;
  }
  return best ?? box;
}
