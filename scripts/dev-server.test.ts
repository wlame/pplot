import { expect, test } from "bun:test";
import { startDevServer } from "./dev-server";

test("the server serves the demo and refuses paths outside it", async () => {
  const server = startDevServer({ port: 0 });
  try {
    const base = `http://localhost:${server.port}`;
    const page = await fetch(`${base}/`);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("<pplot-map");
    const sample = await fetch(`${base}/samples/shop.json`);
    expect(sample.headers.get("content-type")).toContain("application/json");
    // The list of maps, and a map that exists only as a recipe of the documentation.
    const list = (await (await fetch(`${base}/maps.json`)).json()) as Array<{ id: string }>;
    expect(list.map((entry) => entry.id)).toContain("recipe-14");
    const recipe = await fetch(`${base}/samples/recipe-14.json`);
    expect(((await recipe.json()) as { version: number }).version).toBe(1);
    const bundle = await fetch(`${base}/dist/define.js`);
    expect(bundle.headers.get("content-type")).toContain("javascript");
    expect(await bundle.text()).toContain("pplot-map");
    expect((await fetch(`${base}/missing.txt`)).status).toBe(404);
    expect((await fetch(`${base}/..%2Fpackage.json`)).status).toBe(404);
    expect((await fetch(`${base}/%2e%2e/justfile`)).status).toBe(404);
    expect((await fetch(`${base}/%E0%A4%A`)).status).toBe(404);
  } finally {
    server.stop();
  }
});
