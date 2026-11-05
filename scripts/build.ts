/**
 * Builds the publishable package:
 *   1. bundles the two entry points into packages/panora/dist as browser ES modules;
 *   2. emits the type declaration files with the TypeScript compiler.
 *
 * Run it through `just build`, which executes it inside Docker.
 */
import { rm } from "node:fs/promises";

const PACKAGE_DIR = "packages/panora";
const OUT_DIR = `${PACKAGE_DIR}/dist`;
const ENTRY_POINTS = [`${PACKAGE_DIR}/src/index.ts`, `${PACKAGE_DIR}/src/define.ts`];

await rm(OUT_DIR, { recursive: true, force: true });

// Only bundle the entry points that exist, so the build works at every stage of the project.
const existingEntries: string[] = [];
for (const entry of ENTRY_POINTS) {
  if (await Bun.file(entry).exists()) existingEntries.push(entry);
}

const result = await Bun.build({
  entrypoints: existingEntries,
  outdir: OUT_DIR,
  target: "browser",
  format: "esm",
  sourcemap: "linked",
});
if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}

// `bun x tsc` runs the compiler from node_modules. Declarations only: Bun already made the JS.
const tsc = Bun.spawnSync(["bun", "x", "tsc", "--project", `${PACKAGE_DIR}/tsconfig.build.json`], {
  stdout: "inherit",
  stderr: "inherit",
});
if (tsc.exitCode !== 0) process.exit(tsc.exitCode ?? 1);

console.log(`Built ${existingEntries.length} entry point(s) into ${OUT_DIR}`);
