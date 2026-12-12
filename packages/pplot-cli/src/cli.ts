#!/usr/bin/env bun
/**
 * The `pplot` command. The commands, their options and their help texts are described in
 * `commands.ts`; this file runs them.
 *
 *   pplot compile <root.yaml> --out=<map.json> [--html=<page.html>] [--config=<file>] [--no-layout]
 *   pplot sequence <root.yaml> --tag=<tag> [--depth=<n>] [--theme=light|dark] [--out=<file.svg>]
 *   pplot schema source|map [--out=<file>]
 *   pplot config
 *   pplot --help | --llm-help[=json]
 *
 * It needs the Bun runtime, which provides the YAML parser and the bundler.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { basename, dirname, resolve, sep } from "node:path";
import {
  type CompiledMap,
  checkRules,
  describeConfig,
  normalizeTag,
  readRules,
  resolveConfig,
} from "../../pplot/src/core/index";
import { sequenceSvg } from "../../pplot/src/viewer/sequence-export";
import { DARK_THEME, LIGHT_THEME } from "../../pplot/src/viewer/theme";
import {
  checkArgs,
  EXIT_MAP_ERRORS,
  EXIT_OK,
  EXIT_USAGE,
  llmHelp,
  llmHelpJson,
  parseArgs,
  usageText,
} from "./commands";
import { type CompilerHost, compileMap, formatProblems } from "./compile";
import { DOCUMENTS } from "./documents";
import { buildHtmlPage } from "./html";
import { mapSchema, type Schema, sourceSchema } from "./schema";

/** A compiler host that reads files from one folder and refuses anything outside it. */
export function folderHost(folder: string): CompilerHost {
  const root = resolve(folder);
  return {
    read(path) {
      const full = resolve(root, path);
      // `root` ends with a separator only when it is the top folder itself.
      const prefix = root.endsWith(sep) ? root : root + sep;
      if (full !== root && !full.startsWith(prefix)) return null;
      try {
        return readFileSync(full, "utf8");
      } catch {
        return null;
      }
    },
    parseYaml: (text) => Bun.YAML.parse(text),
  };
}

/** The file name of the bundled viewer that a built program carries next to itself. */
export const PREBUILT_VIEWER = "pplot-viewer.js";

/**
 * The viewer as one script, for the single-file HTML output: the prebuilt one when the
 * program carries it, else bundled from source (in the repository).
 */
async function bundleViewer(): Promise<string> {
  // A built program (the Docker image) carries the viewer, already bundled, next to itself.
  const prebuilt = Bun.file(resolve(import.meta.dir, PREBUILT_VIEWER));
  if (await prebuilt.exists()) return prebuilt.text();
  const entry = resolve(import.meta.dir, "../../pplot/src/define.ts");
  const result = await Bun.build({
    entrypoints: [entry],
    target: "browser",
    format: "esm",
    minify: true,
  });
  const output = result.outputs[0];
  if (!result.success || !output)
    throw new Error(`The viewer could not be bundled:\n${result.logs.join("\n")}`);
  return output.text();
}

/** The schemas `pplot schema` prints, by the name on the command line. */
const SCHEMAS: Readonly<Record<string, () => Schema>> = { source: sourceSchema, map: mapSchema };

/** `pplot schema`: prints or writes the JSON Schema of one of the two formats. */
async function runSchema(
  which: string,
  flags: ReadonlyMap<string, string>,
  print: (text: string) => void,
  printError: (text: string) => void,
): Promise<number> {
  const text = JSON.stringify(SCHEMAS[which]!(), null, 2);
  const out = flags.get("out");
  if (!out) {
    print(text);
    return EXIT_OK;
  }
  mkdirSync(dirname(resolve(out)), { recursive: true });
  await Bun.write(out, `${text}\n`);
  printError(`Wrote ${out}.`);
  return EXIT_OK;
}

/** The looks of an exported picture. */
const THEMES = { light: LIGHT_THEME, dark: DARK_THEME } as const;

/**
 * Compiles the root file with the settings file, if one is given. Prints the problems.
 * Returns the compiled map, or the exit code when there is none.
 */
function compileRoot(
  rootFile: string,
  flags: ReadonlyMap<string, string>,
  printError: (text: string) => void,
): { map: CompiledMap; files: number; brokenRequired: number } | number {
  const rootPath = resolve(rootFile);
  const host = folderHost(dirname(rootPath));
  // Settings from a separate file. The file is read as it is given, not inside the map's folder.
  let settings: unknown;
  const settingsFile = flags.get("config");
  if (settingsFile !== undefined) {
    try {
      settings = Bun.YAML.parse(readFileSync(resolve(settingsFile), "utf8"));
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : String(cause);
      printError(`The settings file ${settingsFile} cannot be read: ${reason}`);
      return EXIT_USAGE;
    }
  }
  const result = compileMap(basename(rootPath), host, {
    layout: !flags.has("no-layout"),
    config: settings,
  });
  if (result.problems.length > 0) printError(formatProblems(result.problems));
  if (!result.map) {
    printError(
      `The map was not compiled: ${result.problems.filter((p) => p.severity === "error").length} error(s).`,
    );
    return EXIT_MAP_ERRORS;
  }
  return { map: result.map, files: result.files.length, brokenRequired: result.brokenRequired };
}

/**
 * Says that rules with `severity: error` are broken, and gives the exit code for it.
 * Returns the exit code for success when none is broken.
 */
function requiredRulesCode(broken: number, printError: (text: string) => void): number {
  if (broken === 0) return EXIT_OK;
  printError(
    `${broken} finding(s) break a rule with "severity: error". Open the map and choose the rule in the map key to see them.`,
  );
  return EXIT_MAP_ERRORS;
}

/** `pplot check`: checks the map and its rules, and writes nothing. */
async function runCheck(
  rootFile: string,
  flags: ReadonlyMap<string, string>,
  print: (text: string) => void,
  printError: (text: string) => void,
): Promise<number> {
  // The layout is not needed for a check.
  const compiled = compileRoot(rootFile, new Map([...flags, ["no-layout", ""]]), printError);
  if (typeof compiled === "number") return compiled;
  const { map } = compiled;
  const ids = new Set(map.nodes.map((node) => node.id));
  const { rules } = readRules(map.rules, (id) => ids.has(id));
  const report = checkRules(map.nodes, map.links ?? [], rules);
  let broken = 0;
  rules.forEach((rule, position) => {
    const count = report.broken[position]!.length;
    if (count > 0) broken++;
    const result = count === 0 ? "holds" : `broken by ${count} link(s)`;
    print(`rule ${rule.id}${rule.required ? " (required)" : ""}: ${result}`);
  });
  print(
    `Checked ${compiled.files} file(s): ${map.nodes.length} nodes, ${map.links?.length ?? 0} links, ` +
      `${rules.length} rule(s), ${broken} broken.`,
  );
  return requiredRulesCode(compiled.brokenRequired, printError);
}

/** `pplot compile`: writes the map as JSON, as an HTML page, or both. */
async function runCompile(
  rootFile: string,
  flags: ReadonlyMap<string, string>,
  print: (text: string) => void,
  printError: (text: string) => void,
): Promise<number> {
  const out = flags.get("out");
  const html = flags.get("html");
  const compiled = compileRoot(rootFile, flags, printError);
  if (typeof compiled === "number") return compiled;
  const { map } = compiled;
  if (out) {
    mkdirSync(dirname(resolve(out)), { recursive: true });
    await Bun.write(out, `${JSON.stringify(map)}\n`);
  }
  if (html) {
    mkdirSync(dirname(resolve(html)), { recursive: true });
    await Bun.write(html, buildHtmlPage(map, await bundleViewer()));
  }
  const linkCount = map.links?.length ?? 0;
  print(
    `Compiled ${compiled.files} file(s): ${map.nodes.length} nodes, ${linkCount} links.` +
      (out ? ` Wrote ${out}.` : "") +
      (html ? ` Wrote ${html}.` : ""),
  );
  return requiredRulesCode(compiled.brokenRequired, printError);
}

/** The tags that mark numbered links: the scenarios a picture can be made of. */
function scenarioTags(map: CompiledMap): string[] {
  const tags = new Set<string>();
  for (const link of map.links ?? []) {
    if (!(typeof link.step === "number" && link.step > 0) || !Array.isArray(link.tags)) continue;
    for (const tag of link.tags) tags.add(normalizeTag(tag));
  }
  tags.delete("");
  return [...tags].sort();
}

/** `pplot sequence`: the picture of one scenario as SVG, the same as the viewer shows. */
async function runSequence(
  rootFile: string,
  flags: ReadonlyMap<string, string>,
  print: (text: string) => void,
  printError: (text: string) => void,
): Promise<number> {
  // The values were checked against the table of commands (`checkArgs`).
  const tags = (flags.get("tag") ?? "").split(",").map(normalizeTag).filter(Boolean);
  const depthText = flags.get("depth");
  const depth = depthText === undefined ? null : Number(depthText);
  const themeName = flags.get("theme") ?? "light";
  const compiled = compileRoot(rootFile, flags, printError);
  if (typeof compiled === "number") return compiled;
  const { map } = compiled;
  // The compiler has merged the settings file into the map's own settings.
  const settings = resolveConfig(map.config).config.sequence;
  const svg = sequenceSvg(map, {
    tags,
    depth,
    theme: THEMES[themeName as keyof typeof THEMES],
    settings,
  });
  if (svg === null) {
    const known = scenarioTags(map);
    printError(
      `The tag ${tags.join(", ")} marks no numbered links.` +
        (known.length > 0
          ? ` Scenarios in this map: ${known.join(", ")}.`
          : " The map has no scenarios."),
    );
    return EXIT_MAP_ERRORS;
  }
  const out = flags.get("out");
  if (!out) {
    print(svg.trimEnd());
    return EXIT_OK;
  }
  mkdirSync(dirname(resolve(out)), { recursive: true });
  await Bun.write(out, svg);
  printError(`Wrote ${out}.`);
  return EXIT_OK;
}

/** The function that runs each command, by its name in the table of commands. */
type Runner = (
  positional: string[],
  flags: ReadonlyMap<string, string>,
  print: (text: string) => void,
  printError: (text: string) => void,
) => Promise<number>;

const RUNNERS: Readonly<Record<string, Runner>> = {
  compile: (positional, flags, print, printError) =>
    runCompile(positional[0]!, flags, print, printError),
  check: (positional, flags, print, printError) =>
    runCheck(positional[0]!, flags, print, printError),
  sequence: (positional, flags, print, printError) =>
    runSequence(positional[0]!, flags, print, printError),
  schema: (positional, flags, print, printError) =>
    runSchema(positional[0]!, flags, print, printError),
  docs: async (positional, _flags, print) => {
    print(DOCUMENTS[positional[0]!]!.text.trimEnd());
    return EXIT_OK;
  },
  config: async (_positional, _flags, print) => {
    print(describeConfig().trimEnd());
    return EXIT_OK;
  },
};

/** Runs the command. Returns the exit code. Output goes through the two functions given. */
export async function main(
  args: string[],
  print: (text: string) => void = console.log,
  printError: (text: string) => void = console.error,
): Promise<number> {
  const { flags, positional } = parseArgs(args);
  if (flags.has("llm-help")) {
    print((flags.get("llm-help") === "json" ? llmHelpJson() : llmHelp()).trimEnd());
    return EXIT_OK;
  }
  if (flags.has("help") || positional.length === 0) {
    print(usageText());
    return flags.has("help") ? EXIT_OK : EXIT_USAGE;
  }
  const checked = checkArgs(args);
  if ("error" in checked) {
    printError(checked.error);
    printError(usageText());
    return EXIT_USAGE;
  }
  return RUNNERS[checked.command.name]!(checked.positional, checked.flags, print, printError);
}

// True only when this file is run as a program, not when a test imports it.
if (import.meta.main) {
  process.exit(await main(process.argv.slice(2)));
}
