/**
 * The grid strategy: cards in rows, in the order the author declared them.
 * It ignores links. It is the default for containers whose children are not linked.
 */
import { clamp } from "../geometry";
import type { LayoutRequest, LayoutStrategy } from "./strategy";

/** A weight changes a card's side by its square root, within these limits. */
const MIN_SCALE = 0.5;
const MAX_SCALE = 2;

/** Space between cells, as a share of the cell height. */
const GAP_FRACTION = 0.25;

/** Side scale of a card for a weight: weight 4 doubles the width and the height. */
export function scaleForWeight(weight: number): number {
  return clamp(Math.sqrt(weight), MIN_SCALE, MAX_SCALE);
}

/**
 * Chooses how many columns a grid of equal cells should have, so that the whole grid's shape
 * is as close as possible to the target shape.
 *
 * "Close" is measured on a logarithmic scale: a grid twice too wide is as bad as a grid
 * twice too tall. When two counts are equally good, the smaller count wins, which keeps the
 * result deterministic.
 */
export function chooseColumnCount(
  childCount: number,
  cellWidth: number,
  cellHeight: number,
  gap: number,
  targetRatio: number,
): number {
  let best = 1;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let columns = 1; columns <= childCount; columns++) {
    const rows = Math.ceil(childCount / columns);
    const width = columns * cellWidth + (columns - 1) * gap;
    const height = rows * cellHeight + (rows - 1) * gap;
    const distance = Math.abs(Math.log(width / height / targetRatio));
    // Strictly smaller: on a tie the earlier (smaller) column count is kept.
    if (distance < bestDistance - 1e-12) {
      best = columns;
      bestDistance = distance;
    }
  }
  return best;
}

/** Lays children out row by row. Each card is centred in its column and row. */
export const gridLayout: LayoutStrategy = (request: LayoutRequest): Float64Array => {
  const { children, hints, targetRatio } = request;
  const rects = new Float64Array(children.length * 4);
  if (children.length === 0) return rects;

  // The cell is as large as the largest card in each direction.
  let cellWidth = 0;
  let cellHeight = 0;
  for (const child of children) {
    const scale = scaleForWeight(child.weight);
    cellWidth = Math.max(cellWidth, child.ratio * scale);
    cellHeight = Math.max(cellHeight, scale);
  }
  const gap = GAP_FRACTION * cellHeight;

  const hinted = hints.columns;
  const columns =
    typeof hinted === "number" && Number.isInteger(hinted) && hinted >= 1
      ? Math.min(hinted, children.length)
      : chooseColumnCount(children.length, cellWidth, cellHeight, gap, targetRatio);

  // Each column is as wide as its widest card, and each row as high as its highest card.
  // With cards of different sizes this is tighter than giving every card the largest cell.
  const rows = Math.ceil(children.length / columns);
  const columnWidth = new Float64Array(columns);
  const rowHeight = new Float64Array(rows);
  children.forEach((child, i) => {
    const scale = scaleForWeight(child.weight);
    const column = i % columns;
    const row = Math.floor(i / columns);
    columnWidth[column] = Math.max(columnWidth[column]!, child.ratio * scale);
    rowHeight[row] = Math.max(rowHeight[row]!, scale);
  });
  const columnLeft = new Float64Array(columns);
  for (let c = 1; c < columns; c++) columnLeft[c] = columnLeft[c - 1]! + columnWidth[c - 1]! + gap;
  const rowTop = new Float64Array(rows);
  for (let r = 1; r < rows; r++) rowTop[r] = rowTop[r - 1]! + rowHeight[r - 1]! + gap;

  children.forEach((child, i) => {
    const scale = scaleForWeight(child.weight);
    const width = child.ratio * scale;
    const height = scale;
    const column = i % columns;
    const row = Math.floor(i / columns);
    // Each card is centred in its column and row.
    rects[i * 4] = columnLeft[column]! + (columnWidth[column]! - width) / 2;
    rects[i * 4 + 1] = rowTop[row]! + (rowHeight[row]! - height) / 2;
    rects[i * 4 + 2] = width;
    rects[i * 4 + 3] = height;
  });
  return rects;
};
