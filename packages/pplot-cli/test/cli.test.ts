import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, test } from "bun:test";
import { folderHost, main } from "../src/cli";
import { compileMap } from "../src/compile";

const dir = mkdtempSync(join(tmpdir(), "pplot-cli-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
writeFileSync(
  join(dir, "pplot.yaml"),
  "pplot: 1\ntitle: Tiny\nnodes: [{ id: a, children: [{ id: b }] }, { id: c }]\nlinks: [{ from: a/b, to: c }]\n",
);
writeFileSync(join(dir, "broken.yaml"), "pplot: 1\nnodes: [{ id: a }, { id: a }]\n");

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
  const result = await run("compile", join(dir, "pplot.yaml"), `--out=${target}`);
  expect(result.code).toBe(0);
  expect(result.out).toContain("3 nodes, 1 links");
  const map = JSON.parse(readFileSync(target, "utf8"));
  expect(map.title).toBe("Tiny");
  expect(map.layout.rects["a/b"]).toHaveLength(4);
});

test("--no-layout leaves the layout out", async () => {
  const target = join(dir, "bare.json");
  expect(
    (await run("compile", join(dir, "pplot.yaml"), `--out=${target}`, "--no-layout")).code,
  ).toBe(0);
  expect(JSON.parse(readFileSync(target, "utf8")).layout).toBeUndefined();
});

test("--html writes one page with the viewer and the data inside", async () => {
  const target = join(dir, "tiny.html");
  expect((await run("compile", join(dir, "pplot.yaml"), `--html=${target}`)).code).toBe(0);
  const page = readFileSync(target, "utf8");
  expect(page).toContain("<title>Tiny</title>");
  expect(page).toContain("pplot-map");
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
  expect(host.read("pplot.yaml")).toContain("Tiny");
  expect(host.read("../../etc/passwd")).toBeNull();
  expect(host.read("missing.yaml")).toBeNull();
});

test("every sample map in samples/ compiles without errors or warnings", () => {
  const { readdirSync, existsSync } = require("node:fs") as typeof import("node:fs");
  const names = readdirSync("samples").filter((name) => existsSync(`samples/${name}/pplot.yaml`));
  expect(names.length).toBeGreaterThan(0);
  for (const name of names) {
    const result = compileMap("pplot.yaml", folderHost(`samples/${name}`));
    // A broken rule is a finding about the system that the sample shows, not a fault of
    // the file. A sample never breaks a rule with "severity: error".
    expect(result.problems.filter((problem) => problem.code !== "rule-broken")).toEqual([]);
    expect(result.brokenRequired).toBe(0);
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
    join(dir, "pplot.yaml"),
    `--out=${target}`,
    `--config=${settings}`,
  );
  expect(result.code).toBe(0);
  expect(JSON.parse(readFileSync(target, "utf8")).config).toEqual({ arrows: { maxQuiet: 75 } });
  const missing = await run(
    "compile",
    join(dir, "pplot.yaml"),
    `--out=${target}`,
    `--config=${join(dir, "none.yaml")}`,
  );
  expect(missing.code).toBe(2);
  expect(missing.err).toContain("cannot be read");
});

test("schema prints the JSON Schema of either format, and writes it to a file", async () => {
  const source = await run("schema", "source");
  expect(source.code).toBe(0);
  expect(JSON.parse(source.out).title).toBe("pplot map source file");
  const target = join(dir, "schemas", "map.json");
  expect((await run("schema", "map", `--out=${target}`)).code).toBe(0);
  expect(JSON.parse(readFileSync(target, "utf8")).title).toBe("pplot compiled map");
  expect((await run("schema", "other")).code).toBe(2);
  expect((await run("schema", "map", "--tag=x")).code).toBe(2);
});

// ---- The picture of a scenario -----------------------------------------------------

writeFileSync(
  join(dir, "scenario.yaml"),
  `pplot: 1
nodes: [{ id: web }, { id: api, children: [{ id: Controller }] }, { id: bank }]
tags:
  - id: pay
    label: Customer <pays>
    steps:
      - { from: web, to: api/Controller, label: "POST /pay & <go>", returns: receipt }
      - block: optional
        label: if the card is new
        steps: [{ from: api/Controller, to: bank, label: charge }]
`,
);

test("sequence prints the picture of a scenario as SVG", async () => {
  const result = await run("sequence", join(dir, "scenario.yaml"), "--tag=pay");
  expect(result.code).toBe(0);
  expect(result.out.startsWith("<svg")).toBe(true);
  expect(result.out).toContain('xmlns="http://www.w3.org/2000/svg"');
  // Text from the map is escaped, never markup.
  expect(result.out).toContain("1. POST /pay &amp; &lt;go&gt;");
  expect(result.out).not.toContain("<go>");
  expect(result.out).toContain(">optional<");
  expect(result.out).toContain("[if the card is new]");
  // It opens at the overview level: the controller takes part as its service.
  expect(result.out).toContain(">api<");
  expect(result.out).not.toContain(">Controller<");
  // A file has no behaviour.
  expect(result.out).not.toContain("tabindex");
});

test("sequence takes a level, a dark look and a file to write", async () => {
  const target = join(dir, "out", "pay.svg");
  const result = await run(
    "sequence",
    join(dir, "scenario.yaml"),
    "--tag=pay",
    "--depth=1",
    "--theme=dark",
    `--out=${target}`,
  );
  expect(result.code).toBe(0);
  expect(result.err).toContain("Wrote");
  const svg = readFileSync(target, "utf8");
  expect(svg).toContain(">Controller<");
  expect(svg).toContain('fill="#1F1E1C"'); // the dark background
});

test("sequence names the scenarios when the tag has no steps, and checks its options", async () => {
  const missing = await run("sequence", join(dir, "scenario.yaml"), "--tag=refund");
  expect(missing.code).toBe(1);
  expect(missing.err).toContain("Scenarios in this map: pay.");
  for (const wrong of [[], ["--tag=pay", "--depth=-1"], ["--tag=pay", "--theme=pink"]]) {
    expect((await run("sequence", join(dir, "scenario.yaml"), ...wrong)).code).toBe(2);
  }
  // An option of the other command is not accepted.
  expect((await run("sequence", join(dir, "scenario.yaml"), "--tag=pay", "--html=x")).code).toBe(2);
});

// ---- Rules ------------------------------------------------------------------------

/** A map of two services that call each other, with the rules given. */
function writeRules(name: string, rules: string): string {
  const file = join(dir, name);
  writeFileSync(
    file,
    `pplot: 1
nodes:
  - { id: web, kind: service }
  - { id: api, kind: service }
  - { id: db, kind: database }
links:
  - { from: web, to: api, kind: calls }
  - { from: api, to: web, kind: calls }
  - { from: web, to: db, kind: reads }
rules:
${rules}`,
  );
  return file;
}

test("check reports every rule, writes nothing, and passes while only warnings are broken", async () => {
  const file = writeRules(
    "warned.yaml",
    `  - { id: api-owns-db, description: Only the api reads the database., deny: { from: { not: { id: api } }, to: { id: db } } }
  - { id: no-writes, deny: { link: writes } }
`,
  );
  const result = await run("check", file);
  expect(result.code).toBe(0);
  expect(result.out).toBe(
    [
      "rule api-owns-db: broken by 1 link(s)",
      "rule no-writes: holds",
      "Checked 1 file(s): 3 nodes, 3 links, 2 rule(s), 1 broken.",
    ].join("\n"),
  );
  expect(result.err).toBe(
    'warning: warned.yaml: Link 2 from "web" to "db" breaks the rule "api-owns-db": Only the api reads the database. [rule-broken]',
  );
});

test("a broken rule with severity error makes check and compile exit with 1; compile still writes the map", async () => {
  const file = join(dir, "required.yaml");
  writeFileSync(
    file,
    `pplot: 1
nodes:
  - id: root
    children: [{ id: web }, { id: api }, { id: db }]
links:
  - { from: root/web, to: root/api }
  - { from: root/api, to: root/web }
  - { from: root/web, to: root/db }
rules:
  - { id: no-cycles, cycles: root, severity: error }
`,
  );
  const checked = await run("check", file);
  expect(checked.code).toBe(1);
  expect(checked.out).toContain("rule no-cycles (required): broken by 2 link(s)");
  expect(checked.err).toContain(
    'The children "root/web", "root/api" of "root" lead to each other in a circle. This breaks the required rule "no-cycles" [rule-broken]',
  );
  expect(checked.err).toContain('1 finding(s) break a rule with "severity: error".');
  const target = join(dir, "required.json");
  const compiled = await run("compile", file, `--out=${target}`);
  expect(compiled.code).toBe(1);
  expect(JSON.parse(readFileSync(target, "utf8")).rules).toEqual([
    { id: "no-cycles", cycles: "root", severity: "error" },
  ]);
});

test("check takes no --out, and a rule that cannot be used is a warning", async () => {
  expect((await run("check", join(dir, "pplot.yaml"), "--out=x.json")).code).toBe(2);
  const file = writeRules("unusable.yaml", "  - { id: odd, deny: {}, colour: red }\n");
  const result = await run("check", file);
  expect(result.code).toBe(0);
  expect(result.err).toContain(
    'The rule "odd" has an unknown field "colour". It is ignored. [unknown-field]',
  );
  expect(result.err).toContain(
    'The rule "odd" cannot be used: "deny" needs "from", "to" or "link". It is left out. [bad-rule]',
  );
  expect(result.out).toContain("0 rule(s), 0 broken.");
});
