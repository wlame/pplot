import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "bun:test";
import {
  DARK_THEME,
  LIGHT_THEME,
  readTheme,
  THEME_TOKENS,
  type ThemeTokenName,
  themeCss,
  tokenProperty,
} from "../../src/viewer/theme";

const NAMES = Object.keys(THEME_TOKENS) as ThemeTokenName[];

test("the built-in looks come from the table of tokens", () => {
  expect(LIGHT_THEME.background).toBe(THEME_TOKENS.background.light);
  expect(DARK_THEME.background).toBe(THEME_TOKENS.background.dark);
  expect(LIGHT_THEME.cardFill).toBe(THEME_TOKENS.surface.light);
  expect(DARK_THEME.cardBorderHover).toBe(THEME_TOKENS["border-strong"].dark);
  expect(LIGHT_THEME.tones.teal).toBe(THEME_TOKENS["tone-teal"].light);
  expect(DARK_THEME.tints.gray).toBe(THEME_TOKENS["tint-gray"].dark);
  expect(Object.keys(LIGHT_THEME.tones).sort()).toEqual(Object.keys(LIGHT_THEME.tints).sort());
  expect(Object.isFrozen(LIGHT_THEME)).toBe(true);
});

test("a value set by the page wins over the default; an empty value does not", () => {
  const set: Record<string, string> = {
    "--panora-accent": "  rebeccapurple ",
    "--panora-surface": "",
    "--panora-tint-blue": "#001122",
    "--panora-font": "Georgia, serif",
  };
  const theme = readTheme("dark", (property) => set[property] ?? "");
  expect(theme.accent).toBe("rebeccapurple");
  expect(theme.cardFill).toBe(THEME_TOKENS.surface.dark);
  expect(theme.tints.blue).toBe("#001122");
  expect(theme.font).toBe("Georgia, serif");
  expect(theme.text).toBe(DARK_THEME.text);
});

test("the stylesheet gives every token its light and dark default and lets the page set it", () => {
  const css = themeCss();
  const [light, dark, system] = css.split("\n");
  for (const name of NAMES) {
    const property = tokenProperty(name);
    expect(property).toBe(`--panora-${name}`);
    expect(light).toContain(`--_${name}: var(${property}, ${THEME_TOKENS[name].light});`);
    expect(dark).toContain(`--_${name}: var(${property}, ${THEME_TOKENS[name].dark});`);
    expect(system).toContain(`--_${name}: var(${property}, ${THEME_TOKENS[name].dark});`);
  }
  expect(light!.startsWith(":host {")).toBe(true);
  expect(dark!.startsWith(':host([theme="dark"]) {')).toBe(true);
  // The system's dark look does not apply when the page asks for the light one.
  expect(system).toContain('@media (prefers-color-scheme: dark) { :host(:not([theme="light"]))');
  expect(light).toContain("color-scheme: light;");
  expect(dark).toContain("color-scheme: dark;");
});

test("the README lists every variable that a page can set", () => {
  const readme = readFileSync(resolve(import.meta.dir, "../../../../README.md"), "utf8");
  for (const name of NAMES) expect(readme).toContain(`\`${tokenProperty(name)}\``);
});

test("the ground texture is read from its three variables, with limits", () => {
  expect(LIGHT_THEME.ground).toBe("dots");
  expect(LIGHT_THEME.groundSize).toBe(24);
  expect(LIGHT_THEME.groundColor).toBe(THEME_TOKENS["ground-color"].light);
  const read = (set: Record<string, string>) => readTheme("light", (name) => set[name] ?? "");
  expect(read({ "--panora-ground": " GRID " }).ground).toBe("grid");
  expect(read({ "--panora-ground": "stripes" }).ground).toBe("dots"); // unknown: the default
  expect(read({ "--panora-ground": "none" }).ground).toBe("none");
  expect(read({ "--panora-ground-size": "40px" }).groundSize).toBe(40);
  expect(read({ "--panora-ground-size": "2" }).groundSize).toBe(8);
  expect(read({ "--panora-ground-size": "9999" }).groundSize).toBe(200);
  expect(read({ "--panora-ground-size": "wide" }).groundSize).toBe(24);
  expect(read({ "--panora-ground-color": "#123456" }).groundColor).toBe("#123456");
});
