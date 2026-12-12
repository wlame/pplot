/**
 * The paths picture as an SVG file: the same picture as in the viewer, with its colours
 * written into it, so that it looks the same wherever it is opened.
 *
 * Nothing here needs a browser. The viewer uses it for its "Download SVG" button.
 */
import { buildLinks } from "../core/links";
import { lanePaths } from "../core/paths";
import { buildIndex, labelOf } from "../core/tree";
import type { CompiledMap, NodeId } from "../core/types";
import { buildPathsView, describePaths, pathsCss } from "./paths-view";
import { SVG_NS } from "./sequence-view";
import { SvgText } from "./svg-text";
import type { Theme } from "./theme";

/** The font size of the exported picture. The viewer derives it from its font-size token. */
const EXPORT_FONT_PX = 13;

/** What to draw, and the look. */
export interface PathsExportOptions {
  /** The container with lanes. */
  node: NodeId;
  /** The item whose paths are shown, or null for none. */
  pinned?: NodeId | null;
  theme: Theme;
}

/**
 * The SVG markup of the paths through a container, or null when the map has no such node or
 * the node has fewer than two lanes. The picture carries its own background and style, and
 * no behaviour.
 */
export function pathsSvg(map: CompiledMap, options: PathsExportOptions): string | null {
  const index = buildIndex(map);
  const container = index.ixById.get(options.node);
  if (container === undefined) return null;
  const links = buildLinks(index, map);
  const model = lanePaths(index, links, container);
  if (!model) return null;
  const { theme } = options;
  const pinnedNode =
    typeof options.pinned === "string" ? index.ixById.get(options.pinned) : undefined;
  const pinned = model.items.findIndex((item) => item.node === pinnedNode);
  const root = buildPathsView(
    {
      model,
      title: labelOf(index.nodes[container]!),
      pinned: pinned < 0 ? null : pinned,
      ...describePaths(index, links, map.links ?? [], model),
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
  style.textContent = pathsCss("svg", {
    accent: theme.accent,
    font: theme.font,
    small: `${EXPORT_FONT_PX}px`,
  });
  root.prepend(style);
  return `${root}\n`;
}
