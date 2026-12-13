/**
 * The tuning numbers of the viewer, in one place.
 *
 * Every number that changes how a map looks or behaves is a setting here, with a default and
 * a permitted range. A map can carry its own values (`config` in the map file), and a host
 * page can set values on the element. Anything that is not given keeps its default.
 *
 * The settings are a table (`CONFIG_RULES`), not code: the defaults, the validation and the
 * documentation are all read from that table.
 */

/** When a container opens, by its size on screen. */
export interface DetailConfig {
  /** A container starts to open when it covers this share of the view. */
  openStart: number;
  /** A container is fully open when it covers this share of the view. */
  openEnd: number;
  /** A container never starts to open below this width in pixels. */
  minOpenPx: number;
  /** A container always starts to open at this width in pixels, on any screen. */
  maxOpenPx: number;
}

/** How the children of a container are arranged. Gaps are shares of a card's size. */
export interface LayoutConfig {
  /** Gap between cards in a grid. */
  gridGap: number;
  /** Gap between cards of the same layer in a flow. */
  cardGap: number;
  /** Smallest gap between two layers of a flow. */
  layerGap: number;
  /** Added to the gap between two layers for every arrow that runs through it. */
  layerGapPerArrow: number;
  /** Largest gap between two layers of a flow. */
  layerGapMax: number;
  /** Gap between the bands of a flow that wraps. */
  bandGap: number;
  /** Gap between two lanes of the lanes layout. */
  laneGap: number;
  /** A flow wraps into bands only when it has at least this many layers. */
  minColumnsToWrap: number;
  /** The largest number of bands of a flow that wraps. */
  maxBands: number;
  /** A child of weight 1 is never wider than this share of its container. */
  maxChildWidth: number;
  /** Added to the default weight of a container each time its content doubles. */
  weightPerDoubling: number;
  /** The largest default weight of a container. */
  maxContentWeight: number;
}

/** How arrows are chosen and drawn. */
export interface ArrowConfig {
  /** The largest number of arrows drawn in one frame. */
  maxDrawn: number;
  /** The number of arrows drawn while nothing is selected or pointed at. */
  maxQuiet: number;
  /** Labels for off-screen ends are shown without a focus only up to this number. */
  maxEdgeLabels: number;
  /** Opacity of arrows while nothing is in focus. */
  quietOpacity: number;
  /** Opacity of arrows that do not belong to the focus. */
  dimmedOpacity: number;
  /** Opacity of the part of an arrow that a card covers, as a share of the arrow's own. */
  hiddenOpacity: number;
  /** The widest line of an arrow, in pixels. */
  maxWidth: number;
  /** How many pixels wider an arrow gets each time the weight of its links doubles. */
  widthStep: number;
  /** Radius of the rounded corners of a right-angle arrow, in pixels. */
  cornerRadius: number;
  /** Distance between two arrow ends on the same side of a card, in pixels. */
  portSpacing: number;
  /** Distance between two parallel arrow pieces, in pixels. */
  laneSpacing: number;
  /** Space kept between a card and an arrow that goes around it, in pixels. */
  clearance: number;
  /** How many pixels of extra length one corner of an arrow around cards is worth. */
  bendCost: number;
  /** The largest number of arrows per frame that are led around cards. */
  maxDetours: number;
  /** Text size of arrow pills and edge labels, in pixels. */
  captionSize: number;
  /** An arrow shorter than this on screen gets no pill, in pixels. */
  minCaptionLength: number;
}

/** Text sizes in pixels. Text grows with its card between a smallest and a largest size. */
export interface TextConfig {
  titleMin: number;
  titleMax: number;
  /** The title of an open container, in its header. */
  headerMin: number;
  headerMax: number;
  /** Subtitles, summaries, preview lists and counters. */
  smallMin: number;
  smallMax: number;
  /** The largest number of lines of a summary on a card. */
  summaryLines: number;
}

/** The view and how it moves. */
export interface ViewConfig {
  /** The margin of the centre of the view, as a share of the view, on every side. */
  centreInset: number;
  /** How much one press of a zoom key or zoom button zooms. */
  zoomStep: number;
  /** How far one press of Shift and an arrow key moves the view, as a share of the view. */
  panStep: number;
  /** Free space around a container after flying to it, as a share of the view. */
  flyPaddingContainer: number;
  /** Free space around an item without children after flying to it, as a share of the view. */
  flyPaddingLeaf: number;
}

/** Duration of animated camera moves, in milliseconds. */
export interface FlightConfig {
  minMs: number;
  maxMs: number;
  /** Added for every doubling of the zoom between the start and the end of a move. */
  msPerDoubling: number;
}

/** Limits of the lists in the element's panels. */
export interface PanelConfig {
  /** The largest number of search results shown. */
  searchResults: number;
  /** The largest number of links listed in the detail panel. */
  panelLinks: number;
}

/** Sizes of the sequence view of a scenario, in pixels. */
export interface SequenceConfig {
  /** Width of the column of one participant. */
  columnWidth: number;
  /** Height of the row of one step. */
  rowHeight: number;
}

/** All settings. */
export interface PplotConfig {
  detail: DetailConfig;
  layout: LayoutConfig;
  arrows: ArrowConfig;
  text: TextConfig;
  view: ViewConfig;
  flight: FlightConfig;
  panels: PanelConfig;
  sequence: SequenceConfig;
}

/** Any part of the settings. Sections and values that are left out keep their defaults. */
export type ConfigOverrides = { [S in keyof PplotConfig]?: Partial<PplotConfig[S]> };

/** The rule of one setting: its default, its permitted range and one line for a reader. */
export interface ConfigRule {
  default: number;
  min: number;
  max: number;
  /** True when the value must be a whole number. */
  integer?: boolean;
  doc: string;
}

type ConfigRules = { [S in keyof PplotConfig]: { [K in keyof PplotConfig[S]]: ConfigRule } };

const rule = (
  defaultValue: number,
  min: number,
  max: number,
  doc: string,
  integer = false,
): ConfigRule => ({ default: defaultValue, min, max, doc, ...(integer ? { integer } : {}) });

/** Every setting with its rule. This table is the single source of defaults and limits. */
export const CONFIG_RULES: ConfigRules = {
  detail: {
    openStart: rule(0.24, 0.02, 0.6, "A container starts to open at this share of the view."),
    openEnd: rule(0.4, 0.03, 0.95, "A container is fully open at this share of the view."),
    minOpenPx: rule(220, 20, 4000, "A container never starts to open below this width (px)."),
    maxOpenPx: rule(640, 20, 8000, "A container always starts to open at this width (px)."),
  },
  layout: {
    gridGap: rule(0.12, 0, 2, "Gap between cards in a grid, as a share of a card's height."),
    cardGap: rule(0.16, 0, 2, "Gap between cards of one layer, as a share of a card."),
    layerGap: rule(0.22, 0, 2, "Smallest gap between two layers, as a share of a card."),
    layerGapPerArrow: rule(0.045, 0, 1, "Added to a layer gap for every arrow through it."),
    layerGapMax: rule(0.45, 0, 4, "Largest gap between two layers, as a share of a card."),
    bandGap: rule(0.5, 0, 4, "Gap between the bands of a wrapped flow, as a share of a card."),
    laneGap: rule(0.3, 0, 4, "Gap between two lanes, as a share of a card."),
    minColumnsToWrap: rule(5, 2, 1000, "A flow wraps only with at least this many layers.", true),
    maxBands: rule(4, 1, 12, "The largest number of bands of a wrapped flow.", true),
    maxChildWidth: rule(0.56, 0.05, 1, "Largest width of a plain child, as a share of its parent."),
    weightPerDoubling: rule(0.5, 0, 4, "Weight added each time a container's content doubles."),
    maxContentWeight: rule(4, 1, 16, "The largest default weight of a container."),
  },
  arrows: {
    maxDrawn: rule(600, 1, 5000, "The largest number of arrows in one frame.", true),
    maxQuiet: rule(40, 1, 5000, "Arrows drawn while nothing is in focus.", true),
    maxEdgeLabels: rule(10, 0, 200, "Most off-screen labels shown without a focus.", true),
    quietOpacity: rule(0.45, 0.05, 1, "Opacity of arrows while nothing is in focus."),
    dimmedOpacity: rule(0.12, 0, 1, "Opacity of arrows outside the focus."),
    hiddenOpacity: rule(
      0.8,
      0,
      1,
      "Opacity of the part of an arrow behind a card, as a share of the arrow's own; 0 hides it.",
    ),
    maxWidth: rule(4, 1, 16, "The widest line of an arrow (px)."),
    widthStep: rule(
      0.6,
      0,
      4,
      "Extra line width each time the summed weight of an arrow's links doubles (px); 0 draws all arrows alike.",
    ),
    cornerRadius: rule(8, 0, 40, "Corner radius of right-angle arrows (px)."),
    portSpacing: rule(9, 2, 40, "Distance between arrow ends on one side of a card (px)."),
    laneSpacing: rule(6, 2, 40, "Distance between parallel arrow pieces (px)."),
    clearance: rule(12, 2, 60, "Space between a card and an arrow that goes around it (px)."),
    bendCost: rule(
      40,
      0,
      400,
      "Extra length that one corner of an arrow around cards is worth (px).",
    ),
    maxDetours: rule(
      24,
      0,
      500,
      "Most arrows per frame that are led around cards; 0 switches this off.",
      true,
    ),
    captionSize: rule(11, 8, 24, "Text size of arrow pills and edge labels (px)."),
    minCaptionLength: rule(56, 0, 1000, "Arrows shorter than this get no pill (px)."),
  },
  text: {
    titleMin: rule(10, 6, 40, "Smallest title size (px)."),
    titleMax: rule(24, 6, 80, "Largest title size (px)."),
    headerMin: rule(10, 6, 40, "Smallest size of an open container's title (px)."),
    headerMax: rule(14, 6, 80, "Largest size of an open container's title (px)."),
    smallMin: rule(9, 6, 40, "Smallest size of subtitles, summaries and counters (px)."),
    smallMax: rule(14, 6, 80, "Largest size of subtitles, summaries and counters (px)."),
    summaryLines: rule(3, 0, 12, "Most lines of a summary on a card.", true),
  },
  view: {
    centreInset: rule(0.15, 0, 0.45, "Margin of the centre of the view, as a share of the view."),
    zoomStep: rule(1.6, 1.05, 4, "Zoom factor of one key press or button press."),
    panStep: rule(0.2, 0.02, 1, "Move of one key press, as a share of the view's smaller side."),
    flyPaddingContainer: rule(0.06, 0, 0.45, "Space around a container after a flight."),
    flyPaddingLeaf: rule(0.2, 0, 0.45, "Space around a childless item after a flight."),
  },
  flight: {
    minMs: rule(250, 0, 5000, "Shortest animated move (ms)."),
    maxMs: rule(900, 0, 10000, "Longest animated move (ms)."),
    msPerDoubling: rule(140, 0, 2000, "Added per doubling of the zoom (ms)."),
  },
  panels: {
    searchResults: rule(8, 1, 50, "Most search results shown.", true),
    panelLinks: rule(40, 1, 500, "Most links listed in the detail panel.", true),
  },
  sequence: {
    columnWidth: rule(180, 80, 600, "Width of a participant's column in the sequence view (px)."),
    rowHeight: rule(46, 24, 200, "Height of a step's row in the sequence view (px)."),
  },
};

/** Pairs of settings where the first must not be larger than the second. */
const ORDERED_PAIRS: ReadonlyArray<readonly [section: string, low: string, high: string]> = [
  ["detail", "openStart", "openEnd"],
  ["detail", "minOpenPx", "maxOpenPx"],
  ["layout", "layerGap", "layerGapMax"],
  ["text", "titleMin", "titleMax"],
  ["text", "headerMin", "headerMax"],
  ["text", "smallMin", "smallMax"],
  ["flight", "minMs", "maxMs"],
];

/** One thing that is wrong in given settings. The setting concerned keeps its earlier value. */
export interface ConfigProblem {
  /** The setting, as "section.name", or just the section. */
  path: string;
  message: string;
}

type Values = Record<string, Record<string, number>>;
const RULES = CONFIG_RULES as unknown as Record<string, Record<string, ConfigRule>>;

function defaults(): Values {
  const values: Values = {};
  for (const [section, rules] of Object.entries(RULES)) {
    values[section] = {};
    for (const [name, settingRule] of Object.entries(rules)) {
      values[section]![name] = settingRule.default;
    }
  }
  return values;
}

function deepFreeze(values: Values): Readonly<PplotConfig> {
  for (const section of Object.values(values)) Object.freeze(section);
  return Object.freeze(values) as unknown as Readonly<PplotConfig>;
}

/** The settings used when nothing is given. Frozen: it cannot be changed. */
export const DEFAULT_CONFIG: Readonly<PplotConfig> = deepFreeze(defaults());

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Copies the usable values of one layer of overrides into `values` and reports the rest. */
function applyLayer(values: Values, layer: unknown, problems: ConfigProblem[]): void {
  if (layer === undefined || layer === null) return;
  if (!isRecord(layer)) {
    problems.push({ path: "", message: "The settings must be an object of sections." });
    return;
  }
  for (const [section, given] of Object.entries(layer)) {
    // `Object.hasOwn` and not a bare lookup: the name comes from untrusted data.
    if (!Object.hasOwn(RULES, section)) {
      problems.push({ path: section, message: `There is no settings section "${section}".` });
      continue;
    }
    if (!isRecord(given)) {
      problems.push({ path: section, message: `The section "${section}" must be an object.` });
      continue;
    }
    for (const [name, value] of Object.entries(given)) {
      const path = `${section}.${name}`;
      if (!Object.hasOwn(RULES[section]!, name)) {
        problems.push({ path, message: `There is no setting "${path}".` });
        continue;
      }
      const { min, max, integer } = RULES[section]![name]!;
      if (typeof value !== "number" || !Number.isFinite(value)) {
        problems.push({ path, message: `The setting "${path}" must be a number.` });
      } else if (value < min || value > max) {
        problems.push({ path, message: `The setting "${path}" must be from ${min} to ${max}.` });
      } else if (integer && !Number.isInteger(value)) {
        problems.push({ path, message: `The setting "${path}" must be a whole number.` });
      } else {
        values[section]![name] = value;
      }
    }
  }
}

/**
 * Builds the settings from layers of overrides. A later layer wins over an earlier one.
 *
 * Nothing here throws. A value that cannot be used is reported and skipped, so the setting
 * keeps what it had before. A pair that ends up in the wrong order (a smallest size above
 * its largest size, for example) is reported and set back to its defaults.
 */
export function resolveConfig(...layers: unknown[]): {
  config: Readonly<PplotConfig>;
  problems: ConfigProblem[];
} {
  const values = defaults();
  const problems: ConfigProblem[] = [];
  for (const layer of layers) applyLayer(values, layer, problems);
  for (const [section, low, high] of ORDERED_PAIRS) {
    if (values[section]![low]! <= values[section]![high]!) continue;
    problems.push({
      path: `${section}.${low}`,
      message: `"${section}.${low}" must not be larger than "${section}.${high}". Both keep their defaults.`,
    });
    values[section]![low] = RULES[section]![low]!.default;
    values[section]![high] = RULES[section]![high]!.default;
  }
  return { config: deepFreeze(values), problems };
}

/**
 * Joins layers of overrides into one object that holds only the usable values. A later
 * layer wins. Use it to store settings; use `resolveConfig` to get the settings in force.
 */
export function mergeOverrides(...layers: unknown[]): ConfigOverrides {
  const values: Values = {};
  for (const section of Object.keys(RULES)) values[section] = {};
  for (const layer of layers) applyLayer(values, layer, []);
  const kept = Object.entries(values).filter(([, section]) => Object.keys(section).length > 0);
  return Object.fromEntries(kept) as ConfigOverrides;
}

/** True when the overrides name at least one setting of the given section. */
export function overridesSection(overrides: unknown, section: keyof PplotConfig): boolean {
  if (!isRecord(overrides)) return false;
  const given = overrides[section];
  return isRecord(given) && Object.keys(given).length > 0;
}

/**
 * The settings as text in YAML form, with every default and its meaning. It is a complete
 * starting point for a settings file.
 */
export function describeConfig(config: Readonly<PplotConfig> = DEFAULT_CONFIG): string {
  const values = config as unknown as Values;
  const lines: string[] = [];
  for (const [section, rules] of Object.entries(RULES)) {
    lines.push(`${section}:`);
    for (const [name, settingRule] of Object.entries(rules)) {
      lines.push(`  # ${settingRule.doc} Range ${settingRule.min} to ${settingRule.max}.`);
      lines.push(`  ${name}: ${values[section]![name]}`);
    }
  }
  return `${lines.join("\n")}\n`;
}
