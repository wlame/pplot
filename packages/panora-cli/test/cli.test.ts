import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, test } from "bun:test";
import { folderHost, main } from "../src/cli";
import { compileMap } from "../src/compile";

const dir = mkdtempSync(join(tmpdir(), "panora-cli-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
writeFileSync(
  join(dir, "panora.yaml"),
  "panora: 1\ntitle: Tiny\nnodes: [{ id: a, children: [{ id: b }] }, { id: c }]\nlinks: [{ from: a/b, to: c }]\n",
);
writeFileSync(join(dir, "broken.yaml"), "panora: 1\nnodes: [{ id: a }, { id: a }]\n");

async function run(...args: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(
    args,
    (t) => out.push(t),
    (t) => err.push(t),
  );
  return { code, out: out.join("\n"), err: err.join("\n") };
}

test("compile writes the map as JSON and reports what it did", async () => {
  const target = join(dir, "nested", "tiny.json");
  const result = await run("compile", join(dir, "panora.yaml"), `--out=${target}`);
  expect(result.code).toBe(0);
  expect(result.out).toContain("3 nodes, 1 links");
  const map = JSON.parse(readFileSync(target, "utf8"));
  expect(map.title).toBe("Tiny");
  expect(map.layout.rects["a/b"]).toHaveLength(4);
});

test("--no-layout leaves the layout out", async () => {
  const target = join(dir, "bare.json");
  expect(
    (await run("compile", join(dir, "panora.yaml"), `--out=${target}`, "--no-layout")).code,
  ).toBe(0);
  expect(JSON.parse(readFileSync(target, "utf8")).layout).toBeUndefined();
});

test("--html writes one page with the viewer and the data inside", async () => {
  const target = join(dir, "tiny.html");
  expect((await run("compile", join(dir, "panora.yaml"), `--html=${target}`)).code).toBe(0);
  const page = readFileSync(target, "utf8");
  expect(page).toContain("<title>Tiny</title>");
  expect(page).toContain("panora-map");
  expect(page).not.toContain('src="'); // nothing is loaded from outside the file
});

test("a map with errors exits with 1 and names the file", async () => {
  const result = await run("compile", join(dir, "broken.yaml"), `--out=${join(dir, "x.json")}`);
  expect(result.code).toBe(1);
  expect(result.err).toContain("error: broken.yaml:");
  expect(result.err).toContain("[duplicate-id]");
});

test.each([
  [[], 2],
  [["--help"], 0],
  [["compile"], 2],
  [["compile", "x.yaml"], 2],
  [["compile", "x.yaml", "--out=a.json", "--wat"], 2],
  [["frobnicate", "x.yaml", "--out=a.json"], 2],
])("arguments %p exit with %i", async (args, code) => {
  expect((await run(...(args as string[]))).code).toBe(code as number);
});

test("the folder host refuses to read outside its folder", () => {
  const host = folderHost(dir);
  expect(host.read("panora.yaml")).toContain("Tiny");
  expect(host.read("../../etc/passwd")).toBeNull();
  expect(host.read("missing.yaml")).toBeNull();
});

test("every sample map in samples/ compiles without errors or warnings", () => {
  const { readdirSync, existsSync } = require("node:fs") as typeof import("node:fs");
  const names = readdirSync("samples").filter((name) => existsSync(`samples/${name}/panora.yaml`));
  expect(names.length).toBeGreaterThan(0);
  for (const name of names) {
    const result = compileMap("panora.yaml", folderHost(`samples/${name}`));
    expect(result.problems).toEqual([]);
    expect(result.map!.nodes.length).toBeGreaterThan(0);
  }
});

test("config prints every setting with its default as YAML", async () => {
  const result = await run("config");
  expect(result.code).toBe(0);
  const printed = Bun.YAML.parse(result.out) as Record<string, Record<string, number>>;
  expect(printed.arrows!.maxQuiet).toBe(40);
  expect(printed.detail!.openStart).toBe(0.24);
});

test("--config reads settings from a file, and a missing file is a usage error", async () => {
  const settings = join(dir, "settings.yaml");
  writeFileSync(settings, "arrows:\n  maxQuiet: 75\n");
  const target = join(dir, "with-settings.json");
  const result = await run(
    "compile",
    join(dir, "panora.yaml"),
    `--out=${target}`,
    `--config=${settings}`,
  );
  expect(result.code).toBe(0);
  expect(JSON.parse(readFileSync(target, "utf8")).config).toEqual({ arrows: { maxQuiet: 75 } });
  const missing = await run(
    "compile",
    join(dir, "panora.yaml"),
    `--out=${target}`,
    `--config=${join(dir, "none.yaml")}`,
  );
  expect(missing.code).toBe(2);
  expect(missing.err).toContain("cannot be read");
});
