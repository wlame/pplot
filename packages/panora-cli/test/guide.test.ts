import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "bun:test";
import { BUILT_IN_KINDS, CONFIG_RULES, describeConfig } from "../../panora/src/core/index";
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
