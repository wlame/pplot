/**
 * Makes the package tarball that would be published.
 *
 *   bun run scripts/pack.ts <version from git describe>
 *
 * The version of a release comes from the git tag, never from a number kept in source. This
 * script copies the built package into a temporary directory, writes the version into that
 * copy's package.json, and packs it into out/package. Run it through `just pack`, which builds first.
 */
import { cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const PACKAGE_DIR = "packages/panora";
const OUT_DIR = "out/package";
/** A tag such as v1.2.3, or what `git describe` adds after it (v1.2.3-4-gabc123-dirty). */
const TAG_PATTERN = /^v?(\d+\.\d+\.\d+)(?:-(.+))?$/;

/** Turns the output of `git describe` into a valid package version. */
export function packageVersion(described: string): string {
  const match = TAG_PATTERN.exec(described.trim());
  if (!match) {
    // No release tag yet: `git describe --always` printed a bare commit id.
    const id = described.trim().replace(/[^0-9A-Za-z-]/g, "") || "unknown";
    return `0.0.0-dev.${id}`;
  }
  const [, release, extra] = match;
  // "4-gabc123-dirty" becomes the pre-release part "dev.4-gabc123-dirty".
  return extra ? `${release}-dev.${extra}` : release!;
}

if (import.meta.main) {
  const version = packageVersion(process.argv[2] ?? "");
  if (!(await Bun.file(`${PACKAGE_DIR}/dist/index.js`).exists())) {
    console.error("The package is not built. Run `just build` first.");
    process.exit(1);
  }
  // The copy is made outside the repository. Inside it, the pack tool would apply the
  // repository's ignore rules, which exclude build output.
  const stageDir = await mkdtemp(join(tmpdir(), "panora-pack-"));
  await rm(OUT_DIR, { recursive: true, force: true });
  await mkdir(OUT_DIR, { recursive: true });
  await cp(`${PACKAGE_DIR}/dist`, `${stageDir}/dist`, { recursive: true });
  // The JSON Schemas of the formats, for editors and for tools that check maps.
  await cp("schemas", `${stageDir}/schemas`, { recursive: true });
  await cp("README.md", `${stageDir}/README.md`);
  await cp("LICENSE", `${stageDir}/LICENSE`);
  const manifest = await Bun.file(`${PACKAGE_DIR}/package.json`).json();
  manifest.version = version;
  await Bun.write(`${stageDir}/package.json`, `${JSON.stringify(manifest, null, 2)}\n`);

  const pack = Bun.spawnSync(["bun", "pm", "pack", `--destination=${resolve(OUT_DIR)}`], {
    cwd: stageDir,
    stdout: "inherit",
    stderr: "inherit",
  });
  await rm(stageDir, { recursive: true, force: true });
  if (pack.exitCode !== 0) process.exit(pack.exitCode ?? 1);
  console.log(`Packed panora ${version} into ${OUT_DIR}`);
}
