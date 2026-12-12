import { readdirSync } from "node:fs";
import { expect, test } from "bun:test";
import { demoMapEntries, demoMaps, GROUPS, recipeMaps } from "./demo-maps";

test("the demo lists every sample folder, the static maps and every recipe", () => {
  const maps = demoMaps();
  const ids = maps.map((map) => map.id);
  // Every folder of samples/ with a root file is in the list, wherever it is placed.
  for (const folder of readdirSync("samples")) expect(ids).toContain(folder);
  expect(ids).toContain("shop");
  for (let number = 1; number <= 14; number++) expect(ids).toContain(`recipe-${number}`);
  // No id twice: the id is the address of the map.
  expect(new Set(ids).size).toBe(ids.length);
  // The largest system comes first: it is the map a visitor sees without choosing one.
  expect(ids[0]).toBe("ftgo");
});

test("the menu has its groups in order, and a sample without a place comes last", () => {
  const groups = [...new Set(demoMaps().map((map) => map.group))];
  expect(groups).toEqual([GROUPS.systems, GROUPS.tour, GROUPS.recipes, GROUPS.more]);
  const byId = new Map(demoMaps().map((map) => [map.id, map] as const));
  expect(byId.get("feature-tour")!.group).toBe(GROUPS.tour);
  expect(byId.get("order-pipeline")!.group).toBe(GROUPS.more);
});

test("every map of the demo compiles without a problem, and has a name", () => {
  for (const map of demoMaps()) {
    const loaded = map.load();
    // A link that breaks a rule is what a sample shows on purpose, not a fault of its file.
    expect(loaded.problems.filter((problem) => problem.code !== "rule-broken")).toEqual([]);
    expect(loaded.map).not.toBeNull();
    expect(map.name).toContain(`(${loaded.map!.nodes.length} items)`);
  }
});

test("a recipe is named by its section, and the page gets the list without the loaders", () => {
  const entries = demoMapEntries(demoMaps());
  const first = entries.find((entry) => entry.id === "recipe-1")!;
  expect(first.name).toStartWith("1. Service architecture (");
  expect(first.file).toBe("samples/recipe-1.json");
  expect(Object.keys(first).sort()).toEqual(["file", "group", "id", "name"]);
});

test("the recipes are read from their sections; a section without a map is left out", () => {
  const text = [
    "# Recipes",
    "## 1. First",
    "```yaml",
    "pplot: 1",
    "nodes: [{ id: a }]",
    "```",
    "## 2. No map here",
    "Only words.",
    "## Appendix",
    "```yaml",
    "ignored: true",
    "```",
  ].join("\n");
  expect(recipeMaps(text)).toEqual([
    { number: 1, title: "First", yaml: "pplot: 1\nnodes: [{ id: a }]\n" },
  ]);
});

test("a folder without samples and recipes gives an empty list", () => {
  expect(demoMaps("/nonexistent-folder")).toEqual([]);
});
