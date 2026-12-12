/**
 * The dependency matrix as an SVG file: the same picture as in the viewer, with its colours
 * written into it, so that it looks the same wherever it is opened.
 *
 * Nothing here needs a browser. The viewer uses it for its "Download SVG" button.
 */
import { buildLinks } from "../core/links";
import { dependencyMatrix } from "../core/matrix";
import { buildIndex, labelOf } from "../core/tree";
import type { CompiledMap, NodeId } from "../core/types";
import { buildMatrixView, describeMatrix, matrixCss } from "./matrix-view";
import { SVG_NS } from "./sequence-view";
import { SvgText } from "./svg-text";
import type { Theme } from "./theme";

/** The font size of the exported picture. The viewer derives it from its font-size token. */
const EXPORT_FONT_PX = 13;

/** What to draw, and the look. */
export interface MatrixExportOptions {
  /** The container whose children are the rows and columns. */
  node: NodeId;
  theme: Theme;
}

/**
 * The SVG markup of the matrix of a container, or null when the map has no such node or no
 * link joins two of its children. The picture carries its own background and style, and no
 * behaviour.
 */
export function matrixSvg(map: CompiledMap, options: MatrixExportOptions): string | null {
  const index = buildIndex(map);
  const container = index.ixById.get(options.node);
  if (container === undefined) return null;
  const links = buildLinks(index, map);
  const model = dependencyMatrix(index, links, container);
  if (!model) return null;
  const { theme } = options;
  const root = buildMatrixView(
    {
      model,
      title: labelOf(index.nodes[container]!),
      ...describeMatrix(index, links, map.links ?? [], model),
    },
    (name) => new SvgText(name),
  );
  root.setAttribute("xmlns", SVG_NS);
  root.setAttribute("style", `color: ${theme.text}`);
  // A background, so that the picture can be read on any page.
  const background = new SvgText("rect");
  for (const [name, value] of [
    ["width", "100%"],
    ["height", "100%"],
    ["fill", theme.background],
  ]) {
    background.setAttribute(name!, value!);
  }
  root.prepend(background);
  const style = new SvgText("style");
  style.textContent = matrixCss("svg", {
    accent: theme.accent,
    warn: theme.status.warn,
    font: theme.font,
    small: `${EXPORT_FONT_PX}px`,
  });
  root.prepend(style);
  return `${root}\n`;
}
