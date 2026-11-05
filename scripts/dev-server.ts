/**
 * Development server for the demo page.
 *
 *   /dist/index.js, /dist/define.js   bundled from source on every request
 *   everything else                   static files from demo/
 *
 * Run it through `just dev`, which executes it inside Docker and restarts it on change.
 */
import { resolve, sep } from "node:path";

const DEMO_ROOT = resolve("demo");
const SOURCE_ROOT = resolve("packages/panora/src");
/** Bundles that the demo may request, and the source file each one is built from. */
const BUNDLES: Readonly<Record<string, string>> = {
  "/dist/index.js": `${SOURCE_ROOT}/index.ts`,
  "/dist/define.js": `${SOURCE_ROOT}/define.ts`,
};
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
      return entry ? serveBundle(entry) : serveStatic(pathname);
    },
  });
  return { port: server.port ?? options.port, stop: () => server.stop(true) };
}

// `import.meta.main` is true only when this file is run directly, not when a test imports it.
if (import.meta.main) {
  const { port } = startDevServer({ port: DEFAULT_PORT });
  console.log(`Panora demo: http://localhost:${port}`);
}
