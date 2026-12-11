/**
 * Serves a built static site (`just site`) the way GitHub Pages does: below a folder named
 * after the repository. Use it to check the site before it is published.
 *
 * Run it through `just site-serve`, which executes it inside Docker.
 */
import { resolve, sep } from "node:path";

/** The folder the site is served below, like https://<user>.github.io/pplot/. */
export const SITE_PREFIX = "/pplot";
const DEFAULT_PORT = 5174;

/** Starts the server. Port 0 picks a free port; the chosen port is returned. */
export function serveSite(options: { folder: string; port: number }): {
  port: number;
  stop(): void;
} {
  const root = resolve(options.folder);
  const server = Bun.serve({
    port: options.port,
    hostname: "0.0.0.0", // Reachable from outside the container.
    async fetch(request) {
      const { pathname } = new URL(request.url);
      // As on GitHub Pages, the address of the folder without a slash goes to the folder.
      if (pathname === "/" || pathname === SITE_PREFIX) {
        return Response.redirect(`${SITE_PREFIX}/`, 302);
      }
      if (!pathname.startsWith(`${SITE_PREFIX}/`))
        return new Response("Not found", { status: 404 });
      let inside: string;
      try {
        inside = decodeURIComponent(pathname.slice(SITE_PREFIX.length));
      } catch {
        return new Response("Not found", { status: 404 });
      }
      // Resolve the path, then make sure the result is still inside the site folder.
      const filePath = resolve(root, `.${inside === "/" ? "/index.html" : inside}`);
      if (filePath !== root && !filePath.startsWith(root + sep)) {
        return new Response("Not found", { status: 404 });
      }
      const file = Bun.file(filePath);
      if (!(await file.exists())) return new Response("Not found", { status: 404 });
      return new Response(file);
    },
  });
  return { port: server.port ?? options.port, stop: () => server.stop(true) };
}

if (import.meta.main) {
  const folder = process.argv[2] ?? "out/site";
  const { port } = serveSite({ folder, port: DEFAULT_PORT });
  console.log(`pplot demo site: http://localhost:${port}${SITE_PREFIX}/`);
}
