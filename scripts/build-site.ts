/**
 * Builds the demo as a static site: plain files that any web server can serve, such as
 * GitHub Pages. Nothing in it needs a server that runs code.
 *
 *   index.html          the demo page
 *   dist/define.js      the viewer, as one file
 *   maps.json           the list of the demo's maps
 *   samples/<id>.json   every map of that list, compiled
 *
 * The page uses relative addresses only, so the site works at any address, also below a
 * folder (https://<user>.github.io/<repository>/).
 *
 * Run it through `just site`, which executes it inside Docker.
 */
import { copyFile, mkdir, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { formatProblems } from "../packages/pplot-cli/src/compile";
import { demoMapEntries, demoMaps } from "./demo-maps";

/** What a build of the site did. */
export interface SiteReport {
  /** How many maps were written. */
  maps: number;
  /** The maps that could not be compiled, each with its problems as text. */
  failed: string[];
  /** The maps that compiled with warnings, each with its problems as text. */
  warnings: string[];
}

/**
 * Writes the static site into a folder. The folder is emptied first.
 *
 * @param outDir Where the site is written.
 * @param root The folder of the repository.
 */
export async function buildSite(outDir: string, root = process.cwd()): Promise<SiteReport> {
  const out = resolve(root, outDir);
  await rm(out, { recursive: true, force: true });
  await mkdir(resolve(out, "dist"), { recursive: true });
  await mkdir(resolve(out, "samples"), { recursive: true });

  await copyFile(resolve(root, "demo/index.html"), resolve(out, "index.html"));
  // Without this file, GitHub Pages runs the site through Jekyll, which changes some files.
  await writeFile(resolve(out, ".nojekyll"), "");

  const bundle = await Bun.build({
    entrypoints: [resolve(root, "packages/pplot/src/define.ts")],
    target: "browser",
    format: "esm",
    minify: true,
  });
  const output = bundle.outputs[0];
  if (!bundle.success || !output) {
    throw new Error(`The viewer could not be bundled:\n${bundle.logs.map(String).join("\n")}`);
  }
  await writeFile(resolve(out, "dist/define.js"), await output.text());

  const report: SiteReport = { maps: 0, failed: [], warnings: [] };
  const maps = demoMaps(root);
  for (const entry of maps) {
    const { map, problems } = entry.load();
    if (!map) {
      report.failed.push(`${entry.id}:\n${formatProblems(problems)}`);
      continue;
    }
    // A link that breaks a rule is what a sample shows on purpose, not a fault of its file.
    const faults = problems.filter((problem) => problem.code !== "rule-broken");
    if (faults.length > 0) report.warnings.push(`${entry.id}:\n${formatProblems(faults)}`);
    await writeFile(resolve(out, entry.file), JSON.stringify(map));
    report.maps++;
  }
  await writeFile(resolve(out, "maps.json"), JSON.stringify(demoMapEntries(maps), null, 2));
  return report;
}

// `import.meta.main` is true only when this file is run directly, not when a test imports it.
if (import.meta.main) {
  const outDir = process.argv[2] ?? "out/site";
  const report = await buildSite(outDir);
  for (const text of report.warnings) console.warn(text);
  for (const text of report.failed) console.error(text);
  if (report.failed.length > 0) {
    console.error(`${report.failed.length} map(s) could not be compiled. No complete site.`);
    process.exit(1);
  }
  console.log(`Wrote the demo site with ${report.maps} maps into ${outDir}.`);
}
