import { expect, test } from "bun:test";
import { checkArgs, COMMANDS, EXAMPLE_MAP, llmHelp, llmHelpJson, usageText } from "../src/commands";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { main } from "../src/cli";
import { compileMap } from "../src/compile";
import { sourceSchema } from "../src/schema";
import { validate } from "./json-schema";

test("every correct example passes the check of the command line, and every wrong one fails it", () => {
  for (const command of COMMANDS) {
    expect(command.examples.some((example) => example.correct)).toBe(true);
    expect(command.examples.some((example) => !example.correct)).toBe(true);
    for (const example of command.examples) {
      const result = checkArgs(example.args);
      expect({ args: example.args, passes: !("error" in result) }).toEqual({
        args: example.args,
        passes: example.correct,
      });
    }
  }
});

test("the check names what is wrong", () => {
  expect(checkArgs(["build", "x"])).toEqual({ error: "Unknown command: build" });
  expect(checkArgs(["compile", "x", "--out=a", "--force"])).toEqual({
    error: "Unknown option: --force",
  });
  expect(checkArgs(["compile", "x", "--out"])).toEqual({
    error: "--out needs a value: --out=<map.json>",
  });
  expect(checkArgs(["compile"])).toEqual({ error: "compile takes <root.yaml>." });
  expect(checkArgs(["sequence", "x", "--tag=s", "--theme=pink"])).toEqual({
    error: "--theme must be light or dark.",
  });
});

test("the short help lists every command and every option", () => {
  const text = usageText();
  for (const command of COMMANDS) {
    expect(text).toContain(`panora ${command.name}`);
    for (const option of command.options) expect(text).toContain(`--${option.name}`);
  }
  expect(text).toContain("--llm-help");
});

test("the guide for agents has every command, example, field and exit code", () => {
  const text = llmHelp();
  for (const command of COMMANDS) {
    expect(text).toContain(`### ${command.name}`);
    for (const example of command.examples) {
      expect(text).toContain(`\`just panora ${example.args.join(" ")}\``);
    }
  }
  const schema = sourceSchema();
  const parts = [schema, ...Object.values(schema.$defs as Record<string, Record<string, unknown>>)];
  for (const part of parts) {
    for (const field of Object.keys((part.properties ?? {}) as object)) {
      expect(text).toContain(`- \`${field}\` (`);
    }
  }
  for (const code of ["- 0:", "- 1:", "- 2:"]) expect(text).toContain(code);
  expect(text).toContain("docs/describing-systems.md");
});

test("the example map of the guide compiles without problems and fits the schema", () => {
  const result = compileMap("panora.yaml", {
    read: (path) => (path === "panora.yaml" ? EXAMPLE_MAP : null),
    parseYaml: (text) => Bun.YAML.parse(text),
  });
  expect(result.problems).toEqual([]);
  expect(validate(sourceSchema(), Bun.YAML.parse(EXAMPLE_MAP))).toEqual([]);
  expect(llmHelp()).toContain(EXAMPLE_MAP.trimEnd());
});

test("--llm-help prints the guide, and --llm-help=json the same facts as data", async () => {
  const run = async (...args: string[]) => {
    const out: string[] = [];
    const code = await main(
      args,
      (text) => out.push(text),
      () => {},
    );
    return { code, out: out.join("\n") };
  };
  const text = await run("--llm-help");
  expect(text.code).toBe(0);
  expect(text.out.startsWith("# panora: guide for coding agents")).toBe(true);
  const json = await run("--llm-help=json");
  const data = JSON.parse(json.out);
  expect(data.commands.map((command: { name: string }) => command.name)).toEqual(
    COMMANDS.map((command) => command.name),
  );
  expect(data.exitCodes).toHaveLength(3);
  expect(data.sourceSchema.title).toBe("Panora map source file");
  expect(JSON.parse(llmHelpJson()).commands[0]).not.toHaveProperty("check");
  expect((await run("--help")).out).toBe(usageText());
});

test("docs prints each built-in document exactly as it is in the repository", async () => {
  const repo = resolve(import.meta.dir, "../../..");
  const files = {
    index: "llms.txt",
    guide: "docs/guide.md",
    recipes: "docs/recipes.md",
    method: "docs/describing-systems.md",
  };
  for (const [name, path] of Object.entries(files)) {
    const out: string[] = [];
    expect(
      await main(
        ["docs", name],
        (text) => out.push(text),
        () => {},
      ),
    ).toBe(0);
    expect(out.join("\n")).toBe(readFileSync(resolve(repo, path), "utf8").trimEnd());
  }
  expect(
    await main(
      ["docs", "all"],
      () => {},
      () => {},
    ),
  ).toBe(2);
});
