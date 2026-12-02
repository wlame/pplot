#!/usr/bin/env bun
/**
 * The `panora` command.
 *
 *   panora compile <root.yaml> --out=<map.json> [--html=<page.html>] [--config=<file>] [--no-layout]
 *   panora sequence <root.yaml> --tag=<tag> [--depth=<n>] [--theme=light|dark] [--out=<file.svg>]
 *   panora schema source|map [--out=<file>]
 *   panora config
 *
 * It needs the Bun runtime, which provides the YAML parser and the bundler.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { basename, dirname, resolve, sep } from "node:path";
import {
  type CompiledMap,
  describeConfig,
  normalizeTag,
  resolveConfig,
} from "../../panora/src/core/index";
import { sequenceSvg } from "../../panora/src/viewer/sequence-export";
import { DARK_THEME, LIGHT_THEME } from "../../panora/src/viewer/theme";
import { type CompilerHost, compileMap, formatProblems } from "./compile";
import { buildHtmlPage } from "./html";
import { mapSchema, type Schema, sourceSchema } from "./schema";

const USAGE = `Usage:
  panora compile <root.yaml> --out=<map.json> [--html=<page.html>] [--config=<settings.yaml>] [--no-layout]
  panora sequence <root.yaml> --tag=<tag> [--depth=<n>] [--theme=light|dark] [--out=<file.svg>]
  panora schema source|map [--out=<file>]
                    The JSON Schema of the source files (YAML) or of the compiled map (JSON).
  panora config     Print every viewer setting with its default, as a YAML settings file.

Options of compile:
  --out=<file>    Write the compiled map as JSON.
  --html=<file>   Write one self-contained HTML page with the viewer and the map.
  --config=<file> Viewer settings (YAML) that win over the "config" section of the root file.
  --no-layout     Leave the layout out of the JSON; the viewer then computes it when loading.

Options of sequence (the picture of a scenario, as the viewer's sequence view shows it):
  --tag=<tag>     The scenario: a tag on numbered links. Several: --tag=a,b. A tag covers the tags below it.
  --depth=<n>     The level of the participants: 0 is the top level of the map. Default: the
                  coarsest level with two participants (for example the services).
  --theme=<look>  light (default) or dark.
  --out=<file>    Write the SVG to a file. Without it, the SVG is printed.
  --config=<file> Viewer settings (YAML); the "sequence" section sets column width and row height.

  --help          Show this text.

Exit codes: 0 success, 1 the map has errors, 2 wrong usage.`;

const EXIT_OK = 0;
const EXIT_MAP_ERRORS = 1;
const EXIT_USAGE = 2;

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

/** Bundles the viewer from source, for the single-file HTML output. */
async function bundleViewer(): Promise<string> {
  const entry = resolve(import.meta.dir, "../../panora/src/define.ts");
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

/** The options each command accepts. */
const OPTIONS: Readonly<Record<string, ReadonlySet<string>>> = {
  compile: new Set(["out", "html", "config", "no-layout"]),
  sequence: new Set(["tag", "depth", "theme", "out", "config"]),
  schema: new Set(["out"]),
};

/** The schemas `panora schema` prints, by the name on the command line. */
const SCHEMAS: Readonly<Record<string, () => Schema>> = { source: sourceSchema, map: mapSchema };

/** `panora schema`: prints or writes the JSON Schema of one of the two formats. */
async function runSchema(
  which: string,
  flags: ReadonlyMap<string, string>,
  print: (text: string) => void,
  printError: (text: string) => void,
): Promise<number> {
  if (!Object.hasOwn(SCHEMAS, which)) {
    printError(`Give "source" (the YAML files) or "map" (the compiled JSON), not "${which}".`);
    return EXIT_USAGE;
  }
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
): { map: CompiledMap; files: number } | number {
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
  return { map: result.map, files: result.files.length };
}

/** `panora compile`: writes the map as JSON, as an HTML page, or both. */
async function runCompile(
  rootFile: string,
  flags: ReadonlyMap<string, string>,
  print: (text: string) => void,
  printError: (text: string) => void,
): Promise<number> {
  const out = flags.get("out");
  const html = flags.get("html");
  if (!out && !html) {
    printError("Give --out=<file> or --html=<file>.");
    printError(USAGE);
    return EXIT_USAGE;
  }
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
  return EXIT_OK;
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

/** `panora sequence`: the picture of one scenario as SVG, the same as the viewer shows. */
async function runSequence(
  rootFile: string,
  flags: ReadonlyMap<string, string>,
  print: (text: string) => void,
  printError: (text: string) => void,
): Promise<number> {
  const tags = (flags.get("tag") ?? "").split(",").map(normalizeTag).filter(Boolean);
  const depthText = flags.get("depth");
  const depth = depthText === undefined ? null : Number(depthText);
  const themeName = flags.get("theme") ?? "light";
  const wrong =
    tags.length === 0
      ? "Give --tag=<tag>: the scenario to draw."
      : depth !== null && !(Number.isInteger(depth) && depth >= 0)
        ? "--depth must be a whole number, 0 or more."
        : !Object.hasOwn(THEMES, themeName)
          ? "--theme must be light or dark."
          : null;
  if (wrong) {
    printError(wrong);
    printError(USAGE);
    return EXIT_USAGE;
  }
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

/** Runs the command. Returns the exit code. Output goes through the two functions given. */
export async function main(
  args: string[],
  print: (text: string) => void = console.log,
  printError: (text: string) => void = console.error,
): Promise<number> {
  const flags = new Map<string, string>();
  const positional: string[] = [];
  for (const arg of args) {
    if (arg.startsWith("--")) {
      const cut = arg.indexOf("=");
      flags.set(cut < 0 ? arg.slice(2) : arg.slice(2, cut), cut < 0 ? "" : arg.slice(cut + 1));
    } else {
      positional.push(arg);
    }
  }
  if (flags.has("help") || positional.length === 0) {
    print(USAGE);
    return flags.has("help") ? EXIT_OK : EXIT_USAGE;
  }
  if (positional[0] === "config" && positional.length === 1 && flags.size === 0) {
    print(describeConfig().trimEnd());
    return EXIT_OK;
  }
  const [command, rootFile] = positional;
  const known = command !== undefined && Object.hasOwn(OPTIONS, command) ? OPTIONS[command]! : null;
  const unknown = known ? [...flags.keys()].filter((name) => !known.has(name)) : [];
  if (!known || !rootFile || positional.length > 2 || unknown.length > 0) {
    if (unknown.length > 0) printError(`Unknown option: --${unknown[0]}`);
    printError(USAGE);
    return EXIT_USAGE;
  }
  if (command === "schema") return runSchema(rootFile, flags, print, printError);
  return command === "sequence"
    ? runSequence(rootFile, flags, print, printError)
    : runCompile(rootFile, flags, print, printError);
}

// True only when this file is run as a program, not when a test imports it.
if (import.meta.main) {
  process.exit(await main(process.argv.slice(2)));
}
