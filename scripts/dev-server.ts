/**
 * Development server for the demo page.
 *
 *   /dist/index.js, /dist/define.js   bundled from source on every request
 *   /samples/<name>.json              compiled on every request from samples/<name>/panora.yaml,
 *                                     when that folder exists
 *   everything else                   static files from demo/
 *
 * Run it through `just dev`, which executes it inside Docker and restarts it on change.
 */
import { existsSync } from "node:fs";
import { resolve, sep } from "node:path";
import { folderHost } from "../packages/panora-cli/src/cli";
import { compileMap, formatProblems } from "../packages/panora-cli/src/compile";

const DEMO_ROOT = resolve("demo");
const SOURCE_ROOT = resolve("packages/panora/src");
/** Bundles that the demo may request, and the source file each one is built from. */
const BUNDLES: Readonly<Record<string, string>> = {
  "/dist/index.js": `${SOURCE_ROOT}/index.ts`,
  "/dist/define.js": `${SOURCE_ROOT}/define.ts`,
};
const SOURCES_ROOT = resolve("samples");
/** A request for a compiled sample map: only plain names are accepted. */
const SAMPLE_PATH = /^\/samples\/([A-Za-z0-9_-]+)\.json$/;
const DEFAULT_PORT = 5173;

const notFound = () => new Response("Not found", { status: 404 });

async function serveBundle(entry: string): Promise<Response> {
  const result = await Bun.build({ entrypoints: [entry], target: "browser", format: "esm" });
  const output = result.outputs[0];
  if (!result.success || !output) {
    const message = result.logs.map(String).join("\n");
    console.error(message);
    // Shown in the browser console, so a build error is visible where the developer looks.
    return new Response(`console.error(${JSON.stringify(`Build failed:\n${message}`)});`, {
      status: 500,
      headers: { "content-type": "text/javascript; charset=utf-8" },
    });
  }
  return new Response(await output.text(), {
    headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-store" },
  });
}

/**
 * Compiles a map from samples/<name>/ and serves the result. Returns null when there is no
 * such source folder, so that the caller can fall back to a static file.
 */
function serveCompiledSample(name: string): Response | null {
  const folder = resolve(SOURCES_ROOT, name);
  if (!existsSync(resolve(folder, "panora.yaml"))) return null;
  const result = compileMap("panora.yaml", folderHost(folder));
  if (result.problems.length > 0) console.warn(`${name}:\n${formatProblems(result.problems)}`);
  if (!result.map) {
    return new Response(formatProblems(result.problems), {
      status: 422,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }
  return Response.json(result.map, { headers: { "cache-control": "no-store" } });
}

async function serveStatic(pathname: string): Promise<Response> {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return notFound();
  }
  // Resolve the path, then make sure the result is still inside demo/. This rejects every
  // "../" trick, however it is encoded.
  const filePath = resolve(DEMO_ROOT, `.${decoded === "/" ? "/index.html" : decoded}`);
  if (filePath !== DEMO_ROOT && !filePath.startsWith(DEMO_ROOT + sep)) return notFound();
  const file = Bun.file(filePath);
  if (!(await file.exists())) return notFound();
  return new Response(file, { headers: { "cache-control": "no-store" } });
}

/** Starts the server. Port 0 picks a free port; the chosen port is returned. */
export function startDevServer(options: { port: number }): { port: number; stop(): void } {
  const server = Bun.serve({
    port: options.port,
    hostname: "0.0.0.0", // Reachable from outside the container.
    async fetch(request) {
      const { pathname } = new URL(request.url);
      const entry = BUNDLES[pathname];
      if (entry) return serveBundle(entry);
      const sample = SAMPLE_PATH.exec(pathname);
      const compiled = sample ? serveCompiledSample(sample[1]!) : null;
      return compiled ?? serveStatic(pathname);
    },
  });
  return { port: server.port ?? options.port, stop: () => server.stop(true) };
}

// `import.meta.main` is true only when this file is run directly, not when a test imports it.
if (import.meta.main) {
  const { port } = startDevServer({ port: DEFAULT_PORT });
  console.log(`Panora demo: http://localhost:${port}`);
}
