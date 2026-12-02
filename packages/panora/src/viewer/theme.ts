/**
 * Themes: the colours and fonts of the map.
 *
 * Every colour is a token: one row of the table below, with a CSS custom property that a
 * host page can set, a light default and a dark default. A few tokens are not colours but
 * sizes of the panels (text size, corner radius, spacing, shadow); they are only used by the
 * stylesheet. Two things are made from the table:
 *
 * - the stylesheet rules that give the panels their colours (`themeCss`);
 * - the `Theme` object that the canvas drawing code uses (`readTheme`).
 *
 * So the canvas and the panels always agree, and a colour is changed in one place.
 * The drawing code never contains a colour itself; it always asks the theme.
 */
import { MAX_GROUND_SIZE, MIN_GROUND_SIZE } from "../core/ground";
import type { Status } from "../core/status";
import type { Tone } from "../core/types";

/** The colours and fonts that the canvas drawing code uses. */
export interface Theme {
  /** Colour behind the whole map. */
  background: string;
  cardFill: string;
  cardBorder: string;
  /** Border of the card under the pointer. */
  cardBorderHover: string;
  /** Border of the selected card. */
  accent: string;
  text: string;
  textMuted: string;
  /** Colour of an ordinary arrow. */
  link: string;
  /** A CSS font-family list. */
  font: string;
  /** Colour of a kind mark, per tone. */
  tones: Record<Tone, string>;
  /** Pale fill of an area, per tone. */
  tints: Record<Tone, string>;
  /** Colour of the status dot, per state. */
  status: Record<Status, string>;
  /** The pattern of the ground texture behind the map. */
  ground: GroundPattern;
  /** Colour of the ground texture. It should differ only a little from the background. */
  groundColor: string;
  /** The smallest distance between two marks of the ground texture, in pixels. */
  groundSize: number;
}

/** The patterns of the ground texture. "none" leaves the ground plain. */
export type GroundPattern = "dots" | "grid" | "cross" | "none";

const GROUND_PATTERNS: ReadonlySet<string> = new Set(["dots", "grid", "cross", "none"]);

/** The two built-in looks. */
export type ThemeMode = "light" | "dark";

/** One token: a colour or font that a host page can set. */
export interface ThemeToken {
  /** The default in the light look and in the dark look. */
  light: string;
  dark: string;
  /** One line for a reader: what the token colours. */
  doc: string;
}

const token = (light: string, dark: string, doc: string): ThemeToken => ({ light, dark, doc });
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const TONE_NAMES: readonly Tone[] = ["teal", "amber", "purple", "blue", "coral", "gray"];

/**
 * Every token by its name. The CSS custom property of a token is `--panora-<name>`.
 * This table is the single source of the defaults.
 */
export const THEME_TOKENS = {
  background: token("#F6F4EF", "#1F1E1C", "Behind the map and behind the sequence view."),
  surface: token("#FFFFFF", "#2B2A27", "Cards, panels, menus and pills."),
  border: token("#D8D4CA", "#45433E", "Borders of cards, panels and buttons."),
  "border-strong": token("#A8A59B", "#7A776E", "Border of the card under the pointer."),
  text: token("#2C2C2A", "#ECEAE3", "Titles and main text."),
  "text-muted": token("#5F5E5A", "#A8A69D", "Summaries, captions and secondary text."),
  "text-faint": token("#8A877E", "#8F8C83", "Counts and switched-off filters."),
  accent: token("#2F6FD0", "#6FA8F5", "Selection, highlighted arrows and links in the panel."),
  "accent-soft": token("#E6F1FB", "#10263B", "Background of a tag that is in focus."),
  link: token("#77736A", "#9A978E", "Arrows that are not highlighted."),
  hover: token("#F1EFE8", "#3A3935", "Hovered list entries, filter chips and code blocks."),
  focus: token("#378ADD", "#378ADD", "The outline of the element that has the keyboard focus."),
  font: token(FONT, FONT, "The font family of all text."),
  "font-size": token("13px", "13px", "Text size of the panels; smaller text is a share of it."),
  radius: token("8px", "8px", "Corner radius of panels, menus, buttons and the search box."),
  space: token("12px", "12px", "Distance from the border to the controls; gaps are 2/3 of it."),
  shadow: token(
    "0 1px 2px rgb(0 0 0 / 0.06), 0 3px 10px rgb(0 0 0 / 0.07)",
    "0 1px 2px rgb(0 0 0 / 0.4), 0 3px 10px rgb(0 0 0 / 0.3)",
    "Shadow under the controls and panels that float over the map; none is flat.",
  ),
  ground: token("dots", "dots", "The ground texture: dots, grid, cross or none."),
  "ground-color": token("#D6D1C3", "#3B3935", "The marks of the ground texture."),
  "ground-size": token("24", "24", "Smallest distance between two marks, in pixels (8 to 200)."),
  "status-ok": token("#2E9D57", "#46B870", "The status dot of an item that is OK."),
  "status-warn": token("#D9960F", "#EDB02E", "The status dot of an item with a warning."),
  "status-error": token("#D64533", "#F0624F", "The status dot of an item with an error."),
  "status-off": token("#9A978E", "#77746C", "The status dot of an item that is off."),
  "tone-teal": token("#1D9E75", "#1D9E75", "Kind marks with the tone teal (services)."),
  "tone-amber": token("#EF9F27", "#EF9F27", "Kind marks with the tone amber (queues, topics)."),
  "tone-purple": token("#7F77DD", "#7F77DD", "Kind marks with the tone purple (databases)."),
  "tone-blue": token("#378ADD", "#378ADD", "Kind marks with the tone blue (code)."),
  "tone-coral": token("#D85A30", "#D85A30", "Kind marks with the tone coral (files, hosts)."),
  "tone-gray": token("#888780", "#888780", "Kind marks with the tone gray (groups, notes)."),
  "tint-teal": token("#E1F5EE", "#0B2B24", "Tinted areas and bands with the tone teal."),
  "tint-amber": token("#FAEEDA", "#33240C", "Tinted areas and bands with the tone amber."),
  "tint-purple": token("#EEEDFE", "#24223F", "Tinted areas and bands with the tone purple."),
  "tint-blue": token("#E6F1FB", "#10263B", "Tinted areas and bands with the tone blue."),
  "tint-coral": token("#FAECE7", "#38190F", "Tinted areas and bands with the tone coral."),
  "tint-gray": token("#EFEDE6", "#262523", "Tinted areas, lane bands and plain areas."),
} as const satisfies Record<string, ThemeToken>;

/** The name of a token. */
export type ThemeTokenName = keyof typeof THEME_TOKENS;

const TOKEN_NAMES = Object.keys(THEME_TOKENS) as ThemeTokenName[];

/** The CSS custom property that a host page sets for a token: `--panora-accent`. */
export function tokenProperty(name: ThemeTokenName): string {
  return `--panora-${name}`;
}

/**
 * The value of a token inside the element's own stylesheet: `var(--_accent)`.
 * The inner property holds the host page's value when there is one, else the default of the
 * look in force.
 */
export function tokenVar(name: ThemeTokenName): string {
  return `var(--_${name})`;
}

/** The declarations that give every inner property its value for one look. */
function declarations(mode: ThemeMode): string {
  const lines = TOKEN_NAMES.map(
    (name) => `--_${name}: var(${tokenProperty(name)}, ${THEME_TOKENS[name][mode]});`,
  );
  // `color-scheme` makes the browser's own parts (menus, scroll bars) follow the look.
  return `color-scheme: ${mode}; ${lines.join(" ")}`;
}

/**
 * The stylesheet rules that set the tokens on the element.
 *
 * The look is light by default. It is dark when the element has `theme="dark"`, or when the
 * system asks for dark and the element does not have `theme="light"`.
 */
export function themeCss(): string {
  return [
    `:host { ${declarations("light")} }`,
    `:host([theme="dark"]) { ${declarations("dark")} }`,
    `@media (prefers-color-scheme: dark) { :host(:not([theme="light"])) { ${declarations("dark")} } }`,
  ].join("\n");
}

/** The pattern a page asked for, or the default when it is not one of the known patterns. */
function pattern(written: string, mode: ThemeMode): GroundPattern {
  const name = written.toLowerCase();
  return (GROUND_PATTERNS.has(name) ? name : THEME_TOKENS.ground[mode]) as GroundPattern;
}

/** The spacing a page asked for ("32" or "32px"), within its limits, or the default. */
function groundSize(written: string, mode: ThemeMode): number {
  const size = Number.parseFloat(written);
  if (!Number.isFinite(size)) return Number.parseFloat(THEME_TOKENS["ground-size"][mode]);
  return Math.min(MAX_GROUND_SIZE, Math.max(MIN_GROUND_SIZE, size));
}

/**
 * Builds the theme for the canvas.
 *
 * @param mode The look whose defaults are used.
 * @param lookup Returns the value that the host page set for a CSS custom property, or ""
 *   when it set none. The default lookup sets nothing, which gives the built-in look.
 */
export function readTheme(mode: ThemeMode, lookup: (property: string) => string = () => ""): Theme {
  const value = (name: ThemeTokenName): string =>
    lookup(tokenProperty(name)).trim() || THEME_TOKENS[name][mode];
  const perTone = (prefix: "tone" | "tint") =>
    Object.fromEntries(TONE_NAMES.map((tone) => [tone, value(`${prefix}-${tone}`)])) as Record<
      Tone,
      string
    >;
  return Object.freeze({
    background: value("background"),
    cardFill: value("surface"),
    cardBorder: value("border"),
    cardBorderHover: value("border-strong"),
    accent: value("accent"),
    text: value("text"),
    textMuted: value("text-muted"),
    link: value("link"),
    font: value("font"),
    tones: perTone("tone"),
    tints: perTone("tint"),
    status: {
      ok: value("status-ok"),
      warn: value("status-warn"),
      error: value("status-error"),
      off: value("status-off"),
    },
    ground: pattern(value("ground"), mode),
    groundColor: value("ground-color"),
    groundSize: groundSize(value("ground-size"), mode),
  });
}

/** The built-in light and dark looks, with no changes by a host page. */
export const LIGHT_THEME: Theme = readTheme("light");
export const DARK_THEME: Theme = readTheme("dark");
