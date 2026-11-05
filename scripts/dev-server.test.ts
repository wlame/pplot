import { expect, test } from "bun:test";
import { startDevServer } from "./dev-server";

test("the server serves the demo and refuses paths outside it", async () => {
  const server = startDevServer({ port: 0 });
  try {
    const base = `http://localhost:${server.port}`;
    const page = await fetch(`${base}/`);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("<panora-map");
    const sample = await fetch(`${base}/samples/shop.json`);
    expect(sample.headers.get("content-type")).toContain("application/json");
    const bundle = await fetch(`${base}/dist/define.js`);
    expect(bundle.headers.get("content-type")).toContain("javascript");
    expect(await bundle.text()).toContain("panora-map");
    expect((await fetch(`${base}/missing.txt`)).status).toBe(404);
    expect((await fetch(`${base}/..%2Fpackage.json`)).status).toBe(404);
    expect((await fetch(`${base}/%2e%2e/justfile`)).status).toBe(404);
    expect((await fetch(`${base}/%E0%A4%A`)).status).toBe(404);
  } finally {
    server.stop();
  }
});
