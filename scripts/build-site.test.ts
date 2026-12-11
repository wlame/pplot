import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "bun:test";
import { buildSite } from "./build-site";
import { serveSite, SITE_PREFIX } from "./serve-site";

test("the static site has the page, the viewer, the list and every map, and is served below a folder", async () => {
  const folder = mkdtempSync(join(tmpdir(), "pplot-site-"));
  try {
    const report = await buildSite(folder);
    expect(report.failed).toEqual([]);
    expect(report.warnings).toEqual([]);
    const list = JSON.parse(readFileSync(join(folder, "maps.json"), "utf8")) as Array<{
      file: string;
    }>;
    expect(report.maps).toBe(list.length);
    for (const entry of list) {
      const map = JSON.parse(readFileSync(join(folder, entry.file), "utf8"));
      expect(map.version).toBe(1);
    }
    expect(existsSync(join(folder, ".nojekyll"))).toBe(true);
    // The page names its files without a leading "/", so it works below any folder.
    const page = readFileSync(join(folder, "index.html"), "utf8");
    expect(page).toContain('src="dist/define.js"');
    expect(page).not.toMatch(/(src|href)="\/[^/]/);
    expect(page).toContain('fetch("maps.json")');
    expect(readFileSync(join(folder, "dist/define.js"), "utf8")).toContain("pplot-map");

    const server = serveSite({ folder, port: 0 });
    try {
      const base = `http://localhost:${server.port}`;
      const home = await fetch(`${base}${SITE_PREFIX}/`);
      expect(home.status).toBe(200);
      expect(await home.text()).toContain("<pplot-map");
      expect((await fetch(`${base}${SITE_PREFIX}/maps.json`)).status).toBe(200);
      expect((await fetch(`${base}${SITE_PREFIX}/samples/ftgo.json`)).status).toBe(200);
      // The top address leads to the folder; nothing outside the folder is served.
      const top = await fetch(`${base}/`, { redirect: "manual" });
      expect(top.status).toBe(302);
      expect((await fetch(`${base}/maps.json`)).status).toBe(404);
      expect((await fetch(`${base}${SITE_PREFIX}/missing.json`)).status).toBe(404);
      expect((await fetch(`${base}${SITE_PREFIX}/..%2F..%2Fjustfile`)).status).toBe(404);
      expect((await fetch(`${base}${SITE_PREFIX}/%E0%A4%A`)).status).toBe(404);
    } finally {
      server.stop();
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
