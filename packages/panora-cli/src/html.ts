/**
 * Builds a single HTML file that shows a compiled map: the viewer script and the map data
 * are both inside the file, so it can be opened or sent without a server.
 */
import type { CompiledMap } from "../../panora/src/core/index";

/** Escapes text for use inside HTML element content. */
function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * Serialises data for a <script type="application/json"> block.
 * "<" is written as a unicode escape, so no text inside the map can end the script block
 * (for example a label that contains "</script>"). The two line-separator characters that
 * older JavaScript parsers reject inside strings are escaped as well.
 */
export function jsonForScript(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/**
 * @param map The compiled map to embed.
 * @param viewerScript The bundled viewer (the built `define.js`) as text.
 */
export function buildHtmlPage(map: CompiledMap, viewerScript: string): string {
  const title = escapeHtml(map.title ?? "Panora map");
  // The viewer bundle is our own code; "</script" inside it is escaped all the same.
  const script = viewerScript.replace(/<\/script/gi, "<\\/script");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
  :root { color-scheme: light dark; }
  html, body { height: 100%; margin: 0; }
  body { background: #f6f4ef; }
  panora-map { block-size: 100%; }
  @media (prefers-color-scheme: dark) { body { background: #1f1e1c; } }
</style>
</head>
<body>
<panora-map id="map"></panora-map>
<script type="application/json" id="map-data">${jsonForScript(map)}</script>
<script type="module">
${script}
document.getElementById("map").data = JSON.parse(document.getElementById("map-data").textContent);
</script>
</body>
</html>
`;
}
