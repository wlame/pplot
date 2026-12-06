import { expect, test } from "bun:test";
import {
  CONFIG_RULES,
  DEFAULT_CONFIG,
  describeConfig,
  mergeOverrides,
  overridesSection,
  resolveConfig,
} from "../../src/core/config";
import { computeLayout } from "../../src/core/layout/compute";
import { siblingLinks, buildLinks } from "../../src/core/links";
import { buildIndex } from "../../src/core/tree";
import type { CompiledMap } from "../../src/core/types";
import { validateMap } from "../../src/core/validate";
import { n } from "../fixtures";

test("without overrides the settings are the defaults, and every default is inside its range", () => {
  const { config, problems } = resolveConfig();
  expect(problems).toEqual([]);
  expect(config).toEqual(DEFAULT_CONFIG);
  for (const rules of Object.values(CONFIG_RULES)) {
    for (const rule of Object.values(rules)) {
      expect(rule.default).toBeGreaterThanOrEqual(rule.min);
      expect(rule.default).toBeLessThanOrEqual(rule.max);
    }
  }
});

test("a later layer wins, and settings that are not named keep their value", () => {
  const { config, problems } = resolveConfig(
    { arrows: { maxQuiet: 80, cornerRadius: 0 } },
    { arrows: { maxQuiet: 120 } },
    undefined,
    null,
  );
  expect(problems).toEqual([]);
  expect(config.arrows.maxQuiet).toBe(120);
  expect(config.arrows.cornerRadius).toBe(0);
  expect(config.arrows.maxDrawn).toBe(DEFAULT_CONFIG.arrows.maxDrawn);
  expect(Object.isFrozen(config.arrows)).toBe(true);
});

test("values that cannot be used are reported and skipped", () => {
  const { config, problems } = resolveConfig({
    arrows: { maxQuiet: "many", cornerRadius: 999, maxDrawn: 12.5, unknown: 1 },
    nowhere: { a: 1 },
    text: 5,
    __proto__: { polluted: 1 },
  });
  expect(config).toEqual(DEFAULT_CONFIG);
  expect(problems.map((p) => p.path).sort()).toEqual([
    "arrows.cornerRadius",
    "arrows.maxDrawn",
    "arrows.maxQuiet",
    "arrows.unknown",
    "nowhere",
    "text",
  ]);
  expect(resolveConfig(7).problems).toHaveLength(1);
  expect(resolveConfig(JSON.parse('{"constructor": {"x": 1}}')).problems).toHaveLength(1);
});

test("a smallest value above its largest value is reported, and both go back to the defaults", () => {
  const { config, problems } = resolveConfig({ text: { titleMin: 30, titleMax: 12 } });
  expect(problems).toHaveLength(1);
  expect(problems[0]!.path).toBe("text.titleMin");
  expect(config.text.titleMin).toBe(DEFAULT_CONFIG.text.titleMin);
  expect(config.text.titleMax).toBe(DEFAULT_CONFIG.text.titleMax);
});

test("overrides are merged into one object with only the usable values", () => {
  expect(
    mergeOverrides({ arrows: { maxQuiet: 80, bad: 1 }, view: {} }, { arrows: { maxQuiet: 90 } }),
  ).toEqual({ arrows: { maxQuiet: 90 } });
  expect(mergeOverrides(undefined, "x")).toEqual({});
  expect(overridesSection({ layout: { gridGap: 0.3 } }, "layout")).toBe(true);
  expect(overridesSection({ layout: {} }, "layout")).toBe(false);
  expect(overridesSection(null, "layout")).toBe(false);
});

test("the description lists every setting and can be read back as overrides", () => {
  const text = describeConfig();
  for (const [section, rules] of Object.entries(CONFIG_RULES)) {
    expect(text).toContain(`${section}:`);
    for (const name of Object.keys(rules)) expect(text).toContain(`  ${name}: `);
  }
  expect(resolveConfig(Bun.YAML.parse(text)).problems).toEqual([]);
});

test("a map reports settings it cannot use as warnings and stays usable", () => {
  const result = validateMap({ version: 1, nodes: [n("a")], config: { arrows: { maxQuiet: -1 } } });
  expect(result.ok).toBe(true);
  expect(result.problems.map((p) => p.code)).toEqual(["bad-config"]);
});

test("layout settings change the computed layout", () => {
  const map: CompiledMap = {
    version: 1,
    nodes: [n("box"), n("box/a"), n("box/b"), n("box/c")],
    links: [
      { from: "box/a", to: "box/b" },
      { from: "box/b", to: "box/c" },
    ],
  };
  const index = buildIndex(map);
  const links = siblingLinks(index, buildLinks(index, map));
  const widthOfA = (layerGap: number) =>
    computeLayout(index, links, { ...DEFAULT_CONFIG.layout, layerGap, layerGapMax: 4 }).layout
      .rects[index.ixById.get("box/a")! * 4 + 2]!;
  // Wider gaps leave less room for the cards of the flow.
  expect(widthOfA(1.5)).toBeLessThan(widthOfA(0.1));
});
