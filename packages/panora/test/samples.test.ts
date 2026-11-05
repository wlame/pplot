import { readdirSync } from "node:fs";
import { expect, test } from "bun:test";
import { validateMap } from "../src/core/validate";

const SAMPLES_DIR = "demo/samples";
const samples = readdirSync(SAMPLES_DIR).filter((name) => name.endsWith(".json"));

test("there is at least one sample map", () => {
  expect(samples.length).toBeGreaterThan(0);
});

test.each(samples)("the sample %s is valid and has no warnings", async (name) => {
  const map = await Bun.file(`${SAMPLES_DIR}/${name}`).json();
  const result = validateMap(map);
  expect(result.problems).toEqual([]);
  expect(result.ok).toBe(true);
});
