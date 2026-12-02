import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { expect, test } from "bun:test";
import { CONFIG_RULES } from "../../panora/src/core/index";
import { folderHost } from "../src/cli";
import { compileMap } from "../src/compile";
import { mapSchema, SCHEMA_KEYWORDS, sourceSchema } from "../src/schema";
import { keywordsOf, validate } from "./json-schema";

const repo = resolve(import.meta.dir, "../../..");
const source = sourceSchema();
const compiled = mapSchema();

/** Every YAML file below a folder. */
function yamlFiles(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".yaml"))
    .map((entry) => join(entry.parentPath, entry.name));
}

/** The complete maps written in a Markdown document: YAML blocks that start with "panora: 1". */
function documentMaps(file: string): string[] {
  const text = readFileSync(join(repo, file), "utf8");
  return [...text.matchAll(/```yaml\n([\s\S]*?)```/g)]
    .map((match) => match[1]!)
    .filter((block) => block.startsWith("panora: 1"));
}

test("the schemas use only keywords that the test validator knows", () => {
  for (const schema of [source, compiled]) {
    expect([...keywordsOf(schema)].filter((word) => !SCHEMA_KEYWORDS.has(word))).toEqual([]);
  }
});

test("every source file of the samples fits the source schema", () => {
  const files = yamlFiles(join(repo, "samples"));
  expect(files.length).toBeGreaterThan(5);
  for (const file of files) {
    const problems = validate(source, Bun.YAML.parse(readFileSync(file, "utf8")));
    expect({ file: relative(repo, file), problems }).toEqual({
      file: relative(repo, file),
      problems: [],
    });
  }
});

test("every complete map in the guide and the recipes fits the source schema", () => {
  const maps = [
    ...documentMaps("docs/guide.md"),
    ...documentMaps("docs/recipes.md"),
    ...documentMaps("docs/describing-systems.md"),
  ];
  expect(maps.length).toBeGreaterThan(5);
  for (const map of maps) {
    const problems = validate(source, Bun.YAML.parse(map));
    expect({ title: map.split("\n")[1], problems }).toEqual({
      title: map.split("\n")[1],
      problems: [],
    });
  }
});

test("compiled maps fit the map schema: every sample and the demo's shop", () => {
  for (const folder of readdirSync(join(repo, "samples"))) {
    const result = compileMap("panora.yaml", folderHost(join(repo, "samples", folder)));
    expect(validate(compiled, result.map)).toEqual([]);
  }
  const shop = JSON.parse(readFileSync(join(repo, "demo/samples/shop.json"), "utf8"));
  expect(validate(compiled, shop)).toEqual([]);
});

test("the source schema finds misspelt fields and wrong values", () => {
  const problemsOf = (yaml: string) => validate(source, Bun.YAML.parse(`panora: 1\n${yaml}`));
  expect(problemsOf("nodes: [{ id: a, colour: red }]")).toEqual([
    '/nodes/0: has an unknown field "colour"',
  ]);
  expect(problemsOf("links: [{ from: a, to: b, retuns: id }]")[0]).toContain('"retuns"');
  expect(problemsOf("nodes: [{ id: a, status: fine }]")[0]).toContain("ok, warn, error, off");
  expect(problemsOf("nodes: [{ id: a b }]")[0]).toContain("must match");
  expect(problemsOf("kinds: { box: { tone: pink } }")[0]).toContain("/kinds/box/tone");
  expect(problemsOf("config: { arrows: { maxQuiet: -5 } }")[0]).toContain("must be at least");
  expect(problemsOf("config: { arrows: { maxQuite: 5 } }")[0]).toContain('"maxQuite"');
  // A block needs a known kind, and steps or branches.
  const steps = (entry: string) => problemsOf(`tags: [{ id: s, steps: [${entry}] }]`);
  expect(steps("{ block: maybe, steps: [] }")).not.toEqual([]);
  expect(steps("{ block: loop }")).not.toEqual([]);
  expect(steps("{ block: loop, steps: [{ from: a, to: b }] }")).toEqual([]);
  expect(validate(source, { nodes: [] })).toEqual(['/: needs "panora"']);
});

test("the map schema checks full ids, stored rectangles and block steps", () => {
  const map = (extra: Record<string, unknown>) => ({ version: 1, nodes: [{ id: "a" }], ...extra });
  expect(validate(compiled, map({}))).toEqual([]);
  expect(validate(compiled, { version: 1, nodes: [{ id: "a//b" }] })[0]).toContain("must match");
  expect(
    validate(compiled, map({ layout: { rootRatio: 1.5, rects: { a: [0, 0, 1] } } }))[0],
  ).toContain("too few items");
  const blocks = [{ kind: "loop", first: 0, last: 2 }];
  expect(validate(compiled, map({ tags: [{ id: "s", blocks }] }))[0]).toContain("at least 1");
  // A compiled map may name its schema, for editors.
  expect(validate(compiled, map({ $schema: "panora-map.schema.json" }))).toEqual([]);
});

test("the schema files in schemas/ are up to date (just schemas writes them)", () => {
  const file = (name: string) => JSON.parse(readFileSync(join(repo, "schemas", name), "utf8"));
  expect(file("panora-source.schema.json")).toEqual(source);
  expect(file("panora-map.schema.json")).toEqual(compiled);
});

test("the config section lists every setting with its range, default and description", () => {
  const config = (source.properties as Record<string, Record<string, unknown>>).config!;
  const sections = config.properties as Record<
    string,
    { properties: Record<string, Record<string, unknown>> }
  >;
  for (const [section, rules] of Object.entries(CONFIG_RULES)) {
    for (const [name, rule] of Object.entries(rules)) {
      expect(sections[section]!.properties[name]).toMatchObject({
        minimum: rule.min,
        maximum: rule.max,
        default: rule.default,
        description: rule.doc,
      });
    }
  }
});
