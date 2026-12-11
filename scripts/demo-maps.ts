/**
 * The maps of the demo page, in one list.
 *
 * The demo shows three kinds of maps:
 *   - the sample maps in samples/<name>/pplot.yaml;
 *   - the compiled map files in demo/samples/ that have no source folder;
 *   - the complete map of every recipe in docs/recipes.md, one per kind of diagram.
 *
 * The development server and the static site build both use this list, and the demo page
 * reads it as `maps.json`. A new sample folder or a new recipe is therefore in the demo
 * without a change to the page.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { CompiledMap } from "../packages/pplot/src/core/index";
import { folderHost } from "../packages/pplot-cli/src/cli";
import { compileMap, type SourceProblem } from "../packages/pplot-cli/src/compile";

/** One entry of the demo's list of maps, as the page reads it. */
export interface DemoMapEntry {
  /** The name in the address of the page: `?map=samples/<id>.json`. */
  id: string;
  /** Where the page loads the compiled map from, relative to the page. */
  file: string;
  /** The text in the menu. */
  name: string;
  /** The heading in the menu under which the map is listed. */
  group: string;
}

/** A map of the demo in its compiled form. `map` is null when it cannot be used. */
export interface LoadedMap {
  map: CompiledMap | null;
  problems: SourceProblem[];
}

/** A map of the demo, with the way to get its compiled form. */
export interface DemoMap extends DemoMapEntry {
  /** Compiles or reads the map. */
  load(): LoadedMap;
}

/** The headings of the menu, in their order. */
export const GROUPS = {
  systems: "Systems",
  tour: "Start here",
  recipes: "Diagram types (the recipes)",
  more: "More examples",
} as const;

/**
 * The sample folders that have a fixed place in the menu, in their order. A sample folder
 * that is not listed here comes after them, under "More examples".
 */
const SAMPLE_PLACES: ReadonlyArray<{ folder: string; group: string }> = [
  { folder: "ftgo", group: GROUPS.systems },
  { folder: "food-delivery", group: GROUPS.systems },
  { folder: "feature-tour", group: GROUPS.tour },
];

/** The text in the menu for a compiled map: its title, and how many items it has. */
function nameOf(map: CompiledMap | null, fallback: string): string {
  if (!map) return fallback;
  return `${map.title ?? fallback} (${map.nodes.length} items)`;
}

/** The complete map of every recipe, with the number and the title of its section. */
export function recipeMaps(text: string): Array<{ number: number; title: string; yaml: string }> {
  const result: Array<{ number: number; title: string; yaml: string }> = [];
  // A section starts at a heading "## 3. Data flow" and ends at the next heading of that
  // level, numbered or not.
  const sections = text.split(/^## (?=\d+\. )/m).slice(1);
  for (const whole of sections) {
    const section = whole.split(/^## /m)[0]!;
    const heading = /^(\d+)\. (.+)$/m.exec(section);
    const block = /```yaml\n([\s\S]*?)```/.exec(section);
    if (!heading || !block) continue;
    result.push({ number: Number(heading[1]), title: heading[2]!.trim(), yaml: block[1]! });
  }
  return result;
}

/** Compiles a map that is one piece of YAML text, with no files around it. */
function compileText(yaml: string): LoadedMap {
  return compileMap("pplot.yaml", {
    read: (path) => (path === "pplot.yaml" ? yaml : null),
    parseYaml: (text) => Bun.YAML.parse(text),
  });
}

/**
 * The maps of the demo, in the order of the menu.
 *
 * @param root The folder of the repository.
 */
export function demoMaps(root = process.cwd()): DemoMap[] {
  const maps: DemoMap[] = [];
  const add = (id: string, group: string, fallback: string, load: DemoMap["load"]) => {
    // The name needs the compiled map; a map is compiled once and kept for `load`.
    let loaded: ReturnType<DemoMap["load"]> | null = null;
    const once = () => {
      loaded ??= load();
      return loaded;
    };
    maps.push({
      id,
      file: `samples/${id}.json`,
      get name() {
        return nameOf(once().map, fallback);
      },
      group,
      load: once,
    });
  };

  // The sample folders: first those with a fixed place, then the others by name.
  const samplesRoot = resolve(root, "samples");
  const folders = existsSync(samplesRoot)
    ? readdirSync(samplesRoot)
        .filter((name) => existsSync(resolve(samplesRoot, name, "pplot.yaml")))
        .sort()
    : [];
  const placed = SAMPLE_PLACES.filter(({ folder }) => folders.includes(folder));
  const others = folders
    .filter((folder) => !placed.some((place) => place.folder === folder))
    .map((folder) => ({ folder, group: GROUPS.more }));
  const addSample = ({ folder, group }: { folder: string; group: string }) =>
    add(folder, group, folder, () =>
      compileMap("pplot.yaml", folderHost(resolve(samplesRoot, folder))),
    );

  // Compiled maps without a source folder, kept as files of the demo.
  const staticRoot = resolve(root, "demo/samples");
  const staticMaps = existsSync(staticRoot)
    ? readdirSync(staticRoot)
        .filter((name) => name.endsWith(".json"))
        .map((name) => name.slice(0, -".json".length))
        .filter((id) => !folders.includes(id))
        .sort()
    : [];
  const addStatic = (id: string) =>
    add(id, GROUPS.systems, id, () => {
      const map = JSON.parse(
        readFileSync(resolve(staticRoot, `${id}.json`), "utf8"),
      ) as CompiledMap;
      return { map, problems: [] };
    });

  for (const place of placed.filter((p) => p.group === GROUPS.systems)) addSample(place);
  for (const id of staticMaps) addStatic(id);
  for (const place of placed.filter((p) => p.group !== GROUPS.systems)) addSample(place);

  const recipesFile = resolve(root, "docs/recipes.md");
  if (existsSync(recipesFile)) {
    for (const recipe of recipeMaps(readFileSync(recipesFile, "utf8"))) {
      const title = `${recipe.number}. ${recipe.title}`;
      add(`recipe-${recipe.number}`, GROUPS.recipes, title, () => {
        const result = compileText(recipe.yaml);
        // The menu shows the name of the recipe, not the title written in its map.
        return { map: result.map ? { ...result.map, title } : null, problems: result.problems };
      });
    }
  }
  for (const other of others) addSample(other);
  return maps;
}

/** The list that the demo page reads: every map without the way to load it. */
export function demoMapEntries(maps: readonly DemoMap[]): DemoMapEntry[] {
  return maps.map(({ id, file, name, group }) => ({ id, file, name, group }));
}
