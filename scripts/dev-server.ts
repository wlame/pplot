/**
 * Development server for the demo page.
 *
 *   /dist/index.js, /dist/define.js   bundled from source on every request
 *   /maps.json                        the list of the demo's maps (see demo-maps.ts)
 *   /samples/<name>.json              a map of that list, compiled on every request: a
 *                                     folder in samples/, or a recipe of docs/recipes.md
 *   everything else                   static files from demo/
 *
 * Run it through `just dev`, which executes it inside Docker and restarts it on change.
 */
import { resolve, sep } from "node:path";
import { formatProblems } from "../packages/pplot-cli/src/compile";
import { demoMapEntries, demoMaps } from "./demo-maps";

const DEMO_ROOT = resolve("demo");
const SOURCE_ROOT = resolve("packages/pplot/src");
/** Bundles that the demo may request, and the source file each one is built from. */
const BUNDLES: Readonly<Record<string, string>> = {
  "/dist/index.js": `${SOURCE_ROOT}/index.ts`,
  "/dist/define.js": `${SOURCE_ROOT}/define.ts`,
};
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
 * Compiles a map of the demo and serves the result. Returns null when the demo has no map
 * of that name, so that the caller can fall back to a static file. The list is made anew
 * for every request, so a change to a sample or a recipe shows after a reload.
 */
function serveCompiledSample(name: string): Response | null {
  const entry = demoMaps().find((map) => map.id === name);
  if (!entry) return null;
  const result = entry.load();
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
      if (pathname === "/maps.json") {
        return Response.json(demoMapEntries(demoMaps()), {
          headers: { "cache-control": "no-store" },
        });
      }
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
  console.log(`pplot demo: http://localhost:${port}`);
}
