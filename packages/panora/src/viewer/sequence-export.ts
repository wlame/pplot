/**
 * The sequence picture as an SVG file: the same picture as in the viewer, with its colours
 * written into it, so that it looks the same wherever it is opened.
 *
 * Nothing here needs a browser. The `panora sequence` command uses it to make the picture
 * from a map file; the viewer uses it for its "Download SVG" button.
 */
import type { SequenceConfig } from "../core/config";
import { resolveKinds } from "../core/kinds";
import { scenarioSequence } from "../core/sequence";
import { buildIndex } from "../core/tree";
import type { CompiledMap } from "../core/types";
import { buildSequenceView, describeSequence, SVG_NS, sequenceCss } from "./sequence-view";
import { SvgText } from "./svg-text";
import type { Theme } from "./theme";

/** Font sizes of the exported picture. The viewer derives them from its font-size token. */
const EXPORT_FONT_PX = 12;
const EXPORT_SMALL_FONT_PX = 11;

/** What to draw: the scenario, its level, and the look. */
export interface SequenceExportOptions {
  /** The tags of the scenario. A tag also covers the tags below it. */
  tags: Iterable<string>;
  /** The level of the participants. Null or left out: the overview level. */
  depth?: number | null;
  theme: Theme;
  settings: SequenceConfig;
}

/**
 * The SVG markup of the sequence of a scenario, or null when the tags mark no links with
 * step numbers. The picture carries its own background and style, and no behaviour.
 */
export function sequenceSvg(map: CompiledMap, options: SequenceExportOptions): string | null {
  const index = buildIndex(map);
  const scenario = scenarioSequence(index, map, new Set(options.tags), options.depth ?? null);
  if (!scenario) return null;
  const { theme } = options;
  const texts = describeSequence(
    index,
    resolveKinds(map.kinds).kinds,
    map.links ?? [],
    scenario.sequence,
    theme,
  );
  const root = buildSequenceView(
    {
      sequence: scenario.sequence,
      blocks: scenario.blocks,
      settings: options.settings,
      ...texts,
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
  style.textContent = sequenceCss("svg", {
    surface: theme.cardFill,
    border: theme.cardBorder,
    accent: theme.accent,
    font: theme.font,
    small: `${EXPORT_FONT_PX}px`,
    tiny: `${EXPORT_SMALL_FONT_PX}px`,
  });
  root.prepend(style);
  return `${root}\n`;
}
