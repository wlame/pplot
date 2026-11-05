import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, test } from "bun:test";
import { shopMap } from "./fixtures";

/**
 * The tests above import the source files directly. A page imports the bundle, and a bundler
 * may remove code that the source run keeps (for example an import that exists only for its
 * side effect). These tests run the real bundle.
 */
const outDir = mkdtempSync(join(tmpdir(), "panora-bundle-"));
afterAll(() => rmSync(outDir, { recursive: true, force: true }));

test("the bundled package validates, lays out and frames a map", async () => {
  const result = await Bun.build({
    entrypoints: ["packages/panora/src/index.ts"],
    outdir: outDir,
    target: "browser",
    format: "esm",
  });
  expect(result.success).toBe(true);
  const bundle = await import(join(outDir, "index.js"));

  const validated = bundle.validateMap(shopMap());
  expect(validated.ok).toBe(true);
  const index = bundle.buildIndex(validated.map);
  const { layout, problems } = bundle.resolveLayout(index, validated.map);
  expect(problems).toEqual([]);
  expect(layout.rects.length).toBe(index.nodes.length * 4);
  const camera = bundle.fitNode(index, layout, bundle.ROOT, { width: 800, height: 600 });
  expect(Number.isFinite(camera.width)).toBe(true);
  expect(bundle.getLayout("grid")).toBeInstanceOf(Function);
});

test("the bundled element shows a map", async () => {
  const result = await Bun.build({
    entrypoints: ["packages/panora/src/define.ts"],
    outdir: outDir,
    target: "browser",
    format: "esm",
  });
  expect(result.success).toBe(true);
  const bundle = await import(join(outDir, "define.js"));
  // The tag "panora-map" may already belong to the source class, so the bundled class gets its own tag.
  const tag = "panora-map-bundled";
  if (!customElements.get(tag))
    customElements.define(tag, class extends bundle.PanoraMapElement {});
  const element = document.body.appendChild(document.createElement(tag)) as HTMLElement & {
    data: unknown;
    status: string;
  };
  element.data = shopMap();
  expect(element.status).toBe("ready");
  element.remove();
});
