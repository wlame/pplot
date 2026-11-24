#!/usr/bin/env bun
/**
 * The `panora` command.
 *
 *   panora compile <root.yaml> --out=<map.json> [--html=<page.html>] [--config=<file>] [--no-layout]
 *   panora config
 *
 * It needs the Bun runtime, which provides the YAML parser and the bundler.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { basename, dirname, resolve, sep } from "node:path";
import { describeConfig } from "../../panora/src/core/index";
import { type CompilerHost, compileMap, formatProblems } from "./compile";
import { buildHtmlPage } from "./html";

const USAGE = `Usage:
  panora compile <root.yaml> --out=<map.json> [--html=<page.html>] [--config=<settings.yaml>] [--no-layout]
  panora config     Print every viewer setting with its default, as a YAML settings file.

Options:
  --out=<file>    Write the compiled map as JSON.
  --html=<file>   Write one self-contained HTML page with the viewer and the map.
  --config=<file> Viewer settings (YAML) that win over the "config" section of the root file.
  --no-layout     Leave the layout out of the JSON; the viewer then computes it when loading.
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
  const known = new Set(["out", "html", "config", "no-layout", "help"]);
  const unknown = [...flags.keys()].filter((name) => !known.has(name));
  const [command, rootFile] = positional;
  const out = flags.get("out");
  const html = flags.get("html");
  if (
    command !== "compile" ||
    !rootFile ||
    positional.length > 2 ||
    unknown.length > 0 ||
    (!out && !html)
  ) {
    if (unknown.length > 0) printError(`Unknown option: --${unknown[0]}`);
    else if (command === "compile" && rootFile && !out && !html)
      printError("Give --out=<file> or --html=<file>.");
    printError(USAGE);
    return EXIT_USAGE;
  }

  const rootPath = resolve(rootFile);
  const host = folderHost(dirname(rootPath));
  const rootName = basename(rootPath);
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
  const result = compileMap(rootName, host, {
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

  if (out) {
    mkdirSync(dirname(resolve(out)), { recursive: true });
    await Bun.write(out, `${JSON.stringify(result.map)}\n`);
  }
  if (html) {
    mkdirSync(dirname(resolve(html)), { recursive: true });
    await Bun.write(html, buildHtmlPage(result.map, await bundleViewer()));
  }
  const linkCount = result.map.links?.length ?? 0;
  print(
    `Compiled ${result.files.length} file(s): ${result.map.nodes.length} nodes, ${linkCount} links.` +
      (out ? ` Wrote ${out}.` : "") +
      (html ? ` Wrote ${html}.` : ""),
  );
  return EXIT_OK;
}

// True only when this file is run as a program, not when a test imports it.
if (import.meta.main) {
  process.exit(await main(process.argv.slice(2)));
}
