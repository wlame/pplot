import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "bun:test";
import {
  BUILT_IN_KINDS,
  buildIndex,
  buildSequence,
  CONFIG_RULES,
  describeConfig,
} from "../../panora/src/core/index";
import { compileMap } from "../src/compile";

// The guide for map authors states facts about the format. These tests fail when the guide
// and the code no longer agree.
const guide = readFileSync(resolve(import.meta.dir, "../../../docs/guide.md"), "utf8");
/** The YAML code blocks of the guide, in order. */
const yamlBlocks = [...guide.matchAll(/```yaml\n([\s\S]*?)```/g)].map((match) => match[1]!);

test("the guide lists every setting with its real default", () => {
  expect(guide).toContain(describeConfig());
  for (const section of Object.keys(CONFIG_RULES)) expect(guide).toContain(`${section}:`);
});

test("the guide names every built-in kind", () => {
  for (const name of Object.keys(BUILT_IN_KINDS)) expect(guide).toContain(`\`${name}\``);
});

test("the complete example of the guide compiles without problems", () => {
  const example = yamlBlocks.at(-1)!;
  const result = compileMap("panora.yaml", {
    read: (path) => (path === "panora.yaml" ? example : null),
    parseYaml: (text) => Bun.YAML.parse(text),
  });
  expect(result.problems).toEqual([]);
  expect(result.map!.nodes.length).toBe(12);
  const steps = result.map!.links!.filter((link) => link.tags?.includes("scenario/place-order"));
  expect(steps.map((link) => link.step)).toEqual([1, 2, 3, 4, 5]);
});

test("every other YAML block of the guide can be read", () => {
  for (const block of yamlBlocks) expect(() => Bun.YAML.parse(block)).not.toThrow();
});

// The recipes: every example is a complete map and must compile without any problem.
const recipes = readFileSync(resolve(import.meta.dir, "../../../docs/recipes.md"), "utf8");
const recipeMaps = [...recipes.matchAll(/```yaml\n([\s\S]*?)```/g)].map((match) => match[1]!);

test("every example of the recipes compiles without problems", () => {
  expect(recipeMaps.length).toBe(12);
  for (const example of recipeMaps) {
    const result = compileMap("panora.yaml", {
      read: (path) => (path === "panora.yaml" ? example : null),
      parseYaml: (text) => Bun.YAML.parse(text),
    });
    expect(result.problems).toEqual([]);
    expect(result.map).not.toBeNull();
  }
});

test("the sequence recipe gives numbered steps, also for the branch below the scenario", () => {
  const example = recipeMaps.find((text) => text.includes("title: Request sequence"))!;
  const map = compileMap("panora.yaml", {
    read: () => example,
    parseYaml: (text) => Bun.YAML.parse(text),
  }).map!;
  const steps = (tag: string) =>
    map.links!.filter((link) => link.tags?.includes(tag)).map((link) => link.step);
  expect(steps("scenario/pay")).toEqual([1, 2, 3, 4, 5, 6]);
  expect(map.tags!.find((tag) => tag.id === "scenario/pay")!.blocks).toEqual([
    { kind: "optional", label: "the customer asked for an invoice", first: 6, last: 6 },
  ]);
  // The text of the recipe says where the two returns are drawn. Check that it is true.
  const index = buildIndex(map);
  const pay = map.links!.map((link) => (link.tags?.includes("scenario/pay") ? 1 : 0));
  const sequence = buildSequence(index, map.links!, {
    flags: Uint8Array.from(pay),
    steps: Float64Array.from(map.links!, (link) => link.step ?? 0),
  });
  const rows = sequence.rows.map((row) => {
    const number = sequence.steps[row.step]!.number;
    return row.isReturn ? `return of ${number}` : `call ${number}`;
  });
  expect(rows).toEqual([
    "call 1",
    "call 2",
    "return of 2",
    "call 3",
    "call 4",
    "return of 1",
    "call 5",
    "call 6",
  ]);
  expect(steps("scenario/pay/declined")).toEqual([1]);
});

test("every YAML block of the method for real systems can be read", () => {
  const text = readFileSync(
    resolve(import.meta.dir, "../../../docs/describing-systems.md"),
    "utf8",
  );
  const blocks = [...text.matchAll(/```yaml\n([\s\S]*?)```/g)].map((match) => match[1]!);
  expect(blocks.length).toBeGreaterThan(0);
  for (const block of blocks) expect(() => Bun.YAML.parse(block)).not.toThrow();
});

test("every relative link in the documents points at a file that exists", () => {
  const repo = resolve(import.meta.dir, "../../..");
  const documents = [
    "README.md",
    "AGENTS.md",
    "llms.txt",
    "docs/guide.md",
    "docs/recipes.md",
    "docs/describing-systems.md",
    "plugins/panora/README.md",
  ];
  const broken: string[] = [];
  for (const document of documents) {
    const text = readFileSync(resolve(repo, document), "utf8");
    for (const [, target] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      // Web addresses and anchors inside the same page are not files.
      if (/^[a-z]+:/.test(target!) || target!.startsWith("#")) continue;
      const path = resolve(repo, document, "..", target!.split("#")[0]!);
      if (!existsSync(path)) broken.push(`${document}: ${target}`);
    }
  }
  expect(broken).toEqual([]);
});
