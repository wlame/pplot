# Panora

Panora is a zoomable map for understanding systems. It shows nested items as cards on a
canvas: far away you see a few large items, and zooming into one reveals what is inside it.

It is a standard web component, `<panora-map>`, with no runtime dependencies. It works in
plain HTML and inside any framework.

**Status: early.** The viewer loads a map, lays it out, draws it, and supports pan and zoom.
Links between items, level-of-detail fading and the text source format are not built yet.

## Requirements

- [Docker](https://www.docker.com/)
- [just](https://github.com/casey/just)

No JavaScript runtime is needed on your machine. Every command runs inside a Docker container.

## Commands

```bash
just deps     # install the development dependencies
just dev      # serve the demo at http://localhost:5173
just ci       # format check, lint, type-check, tests, build
just check    # ci plus the coverage gate
just build    # bundle into packages/panora/dist with type declarations
```

Run `just` without arguments to list every recipe.

## Usage

```html
<script type="module" src="panora/dist/define.js"></script>

<panora-map id="map" style="height: 600px"></panora-map>

<script type="module">
  const map = document.getElementById("map");
  map.data = {
    version: 1,
    nodes: [
      { id: "shop", kind: "area", label: "Online shop" },
      { id: "shop/orders", parentId: "shop", kind: "service", label: "Order service" },
      { id: "shop/orders/Order", parentId: "shop/orders", kind: "class" },
      { id: "shop/db", parentId: "shop", kind: "database", label: "Orders DB" },
    ],
    links: [{ from: "shop/orders/Order", to: "shop/db", kind: "writes" }],
  };
  map.addEventListener("data-error", (event) => console.error(event.detail.problems));
</script>
```

A map can also be loaded from a URL: `<panora-map src="map.json"></panora-map>`.

### Map data

A map is plain JSON: a flat list of nodes and a list of links. It contains no coordinates;
the layout is computed.

- A node's `id` is its path: the id of its parent, a `/`, and its own name. `parentId` names
  the parent and is absent for top-level nodes.
- `kind` chooses the mark and the look. Built-in kinds: `group`, `area`, `service`,
  `database`, `table`, `queue`, `topic`, `module`, `class`, `function`, `external`, `note`,
  `folder`, `file`, `network`, `host`, `port`.
- `label` defaults to the last part of the id.

### API

| Member           | Description                                                       |
| ---------------- | ----------------------------------------------------------------- |
| `data`           | Property. The map to show, or `null`.                             |
| `src`            | Attribute and property. URL of a map to load.                     |
| `status`         | Read-only property: `empty`, `loading`, `ready` or `error`.       |
| `fit()`          | Shows the whole map.                                              |
| `zoomBy(factor)` | Zooms about the centre of the view.                               |
| `data-error`     | Event. `event.detail.problems` lists what is wrong with the data. |

## Project layout

- `packages/panora/src/core/`: pure logic with no browser access (validation, layout,
  camera math). It is testable without a browser.
- `packages/panora/src/viewer/`: the browser layer (drawing, input, the element).
- `demo/`: the demo page and sample maps.
- `scripts/`: the build and the development server.

## License

MIT
