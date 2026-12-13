# pplot

pplot is a zoomable map for understanding systems. You describe a system in YAML files:
its parts, what is inside them, and how they are linked. pplot shows it as one continuous
map. Far away you see a few large items. Zooming into an item opens it and shows what is
inside, with smooth fades. Links between detailed items stay readable at every level,
because they are merged into one arrow while their ends are closed.

The viewer is a standard web component, `<pplot-map>`, with no runtime dependencies. It
works in plain HTML and inside any framework.

**Status: early, usable.** Not published to a package registry yet.

## Requirements

- [Docker](https://www.docker.com/)
- [just](https://github.com/casey/just)

No JavaScript runtime is needed on your machine. Every command runs inside a Docker
container (the `oven/bun` image).

## Try it

```bash
just deps
```

```bash
just dev
```

Then open <http://localhost:5173>. The menu "Map" at the top lists the maps of the demo:

- **Systems:** the FTGO example application (294 items, 189 links) in `samples/ftgo/`, a
  food delivery system from its context down to its deployment, and a small online shop.
- **Start here:** the feature tour (`samples/feature-tour/`). Each of its six areas shows
  one group of features, and the summary of a card says what to try. The menu
  "Perspective" has one entry per stop of the tour.
- **Diagram types:** the complete map of every recipe in [docs/recipes.md](docs/recipes.md),
  one per kind of diagram: architecture, call graph, data flow, sequence, data model,
  network, codebase, events, ownership and health, a change, a state machine, C4 context,
  a pipeline with conditions, and a tree.
- **More examples:** the other folders in `samples/`.

The same demo is published as a static site on GitHub Pages
(<https://wlame.github.io/pplot/>) by `.github/workflows/pages.yml` on every push to
`main`. `just site` builds that site into `out/site`, and `just site-serve` serves it at
<http://localhost:5174/pplot/>, below a folder as GitHub Pages does.

- Scroll to zoom, drag to move, double-click to fly into an item.
- Click an item to highlight its links and open the detail panel.
- Point at a card or an arrow for a tooltip: kind, name, and its links by direction and kind.
- Each arrow carries a pill with the kind and number of its links, for example "calls 3".
  On a large map only the 40 strongest arrows are drawn until you point at or select an
  item; a note at the bottom says so.
- The search box at the top left finds items by name, and by property with words such as
  `kind:database`, `owner:payments`, `status:error`, `tag:team/orders` or `in:shop/api`. Choosing a result selects the item and
  flies to it. Press "/" on the map to jump into the search box.
- The ☰ button opens the map key and filters. Link kinds are chips with counts: press one to
  hide that kind of arrow. Tags are shown as a tree: press any number of them to dim
  everything without those tags. A tag that describes a scenario highlights its calls,
  numbers them on the arrows, and lists them in order. The key shows which mark stands for
  which kind. Filters are kept in the URL.
- The bar beside the search box sets which arrows the map draws: all of them, only those
  of the chosen processes, or none. A process is a tag on links (a request path, a
  pipeline). Click a process to see it alone, Shift-click to add another; `[` and `]` step
  through them and `A` changes the mode. The selected item always keeps its own arrows. A
  map can start with `arrows: processes`, so a busy system opens as its structure.
- A map can carry rules: what its links must not do ("only the order service touches the
  orders tables", "a layer uses only the layers below it", "no cycles between the
  services"). The compiler reports every link that breaks a rule, `pplot check` fails in CI
  when a rule with `severity: error` is broken, and the map key lists the rules: choose one
  to see the links that break it.
- A container whose children are linked with each other has a third picture, the matrix:
  the children as rows and columns, with the number of links in each square, in the order
  of use. A framed square is part of a cycle. Open it with "Show as a matrix" in the
  detail panel or with `X`; a click on a square goes to that arrow on the map.
- The buttons beside the menu of perspectives, and the keys `,` and `.`, step through the
  perspectives in their order. A caption shows the place ("3 of 7") and the description of
  the one in use, so a map with good perspectives is its own guided tour.
- The line of an arrow gets wider with the summed `weight` of its links, so a data-flow
  map shows where most of the traffic goes.
- Two questions need no preparation by the author. Select an item and press "Show what it
  reaches" (or `I`): the item, everything its links lead to and everything that leads to
  it stay bright, through any number of links, and a bar sets the direction and the
  distance. Press "Find a path to…" (or `T`) and choose a second item: the shortest chain
  of links between the two is shown with numbered arrows.
- A container with lanes has a second picture, the paths view: its lanes as columns of
  plain names with curved lines between them, no boxes. Point at a name to see every path
  through it; click to keep them shown; double-click to go to the item on the map. Open it
  with "Show as paths" in the detail panel or with `L` (try the "Incident triage" map).
- The ▤ button (or `O`) opens the outline: the whole tree as a list that folds and unfolds,
  with the number of links in and out on every row. Choosing a row flies there; the
  selected row's links are drawn as arcs to the rows they lead to.
- Hover an arrow to see its label. Click an arrow to see every link behind it, with its
  protocol, comments and example payload (try the arrows of the online shop map).
- Arrows run in horizontal and vertical pieces with rounded corners. Every arrow has its own
  point on a card's side, and arrows that share a corridor run in lanes side by side, so
  you can follow each one. An arrow goes around a card that stands in its way, through the
  free space between the cards; where no free way exists, the part behind the card is
  drawn over it as a faint dashed line, so it never looks like an arrow from that card. An arrow stays visible while you zoom in, as long as one of its
  ends is near the view or its line passes through the view. An arrow keeps its right angles and its pill however far its two cards are, so you can
  zoom into a busy area and follow arrows one by one. Where an arrow leaves the view towards
  a card that is off screen, a label names that card; click the label to fly there. Only
  two cards that almost touch are joined by a short curve.
- The buttons at the bottom right zoom, go up one level, and show the whole map.
- The page keeps the map, the view and the selection in the URL.

A breadcrumb line at the top shows the path from the whole map to the item in the centre
of the view; click a crumb to fly to that container. Each "›" in the line opens a menu of
the items inside the crumb before it. Pointing at an item of the menu (or pressing its own
"›") opens the items inside it as the next column, and a click on a name flies there, so
any item of the map is two clicks away. In the menu, the arrow keys move between items and
levels, and Escape closes it. While you are zoomed in, a minimap at
the bottom right shows the whole map with a frame where the view is; press or drag on it
to move the view. `breadcrumbs="none"` and `minimap="none"` hide them, and `map.location`
is the id of the item in the centre.

Keyboard: click on the map, or press Tab until the map has the focus (a dashed ring marks
the current item). Press "?" on the map for the list of keys. Besides the keys for items
in the table below, there are hotkeys: Shift with an arrow key moves the view, `F` flies
into the item, `U` or Backspace goes up, `M` opens the map key, `O` the outline, `P` goes to the menu of
perspectives, `1` to `9` switch to a perspective, `S` shows the scenario as a sequence, `L` shows
the lanes of a container as paths, `X` shows the links inside a container as a matrix, `I` shows what the item reaches, `T` finds a path to another item, `A` changes which arrows are drawn, and `[` and `]` choose the previous or next process.

| Key          | Action                                                      |
| ------------ | ----------------------------------------------------------- |
| Down, Up     | Next or previous item on the same level                     |
| Right        | Into the item: its first inner item                         |
| Left         | Out: the item around the current one                        |
| Home, End    | First or last item of the level                             |
| Enter, Space | Select the item and open its details                        |
| Escape       | Clear the selection; with nothing selected, go up one level |
| 0            | Show the whole map                                          |
| +, -         | Zoom in, zoom out                                           |

Screen readers read the map as a tree: each item is announced with its name, kind, number
of inner items, summary, level and position ("3 of 7"). Selections are spoken, and the detail
panel is ordinary page content.

## Commands

```bash
just            # list every recipe
just dev        # serve the demo at http://localhost:5173
just site       # build the demo as a static site in out/site (what GitHub Pages serves)
just site-serve # build it and serve it at http://localhost:5174/pplot/
just ci         # format check, lint, type-check, tests, build
just check      # ci plus the coverage gate
just build      # bundle the viewer into packages/pplot/dist with type declarations
just samples    # compile every map in samples/ into out/ (JSON and one HTML page each)
just pack       # build, then make the package tarball in out/package
```

A release is a git tag of the form `vX.Y.Z`; no version number is kept in source.
`just release 1.2.0` (or `just bump patch`) checks the tree, runs the gates, makes the tag
and the tarball, and prints the commands that publish. It sends nothing anywhere itself.

Compile your own map:

```bash
just pplot compile path/to/pplot.yaml --out=out/map.json --html=out/map.html
```

`--html` writes one self-contained page with the viewer and the map inside. It can be
opened from disk or sent to someone, with no server. The short form makes only the page:

```bash
just html path/to/pplot.yaml               # writes out/<folder name>.html
just html path/to/pplot.yaml out/map.html  # or a page of your choice
```

Save the sequence of a scenario as a picture, with no browser (for documents and reviews):

```bash
just pplot sequence path/to/pplot.yaml --tag=scenario/checkout --out=out/checkout.svg
```

It is the same picture as the viewer's sequence view. `--depth=<n>` picks the level of the
participants (default: the overview level), `--theme=dark` the dark look. In the viewer,
"Download SVG" in the bar of the sequence view saves the picture that is shown, and
`map.exportSequence()` returns it as text.

`just pplot --llm-help` prints one self-contained guide for coding agents: every command
with correct and wrong examples, every field of the format, a complete example map and the
common mistakes. `--llm-help=json` gives the same facts as data.

## Use it in your own repository

Only Docker is needed. The image `ghcr.io/wlame/pplot` carries the command, the viewer for
the HTML pages, and the documents of its version:

```bash
docker run --rm --user "$(id -u):$(id -g)" -v "$PWD:/work" ghcr.io/wlame/pplot:1 compile docs/map/pplot.yaml --html=out/map.html
```

Tags: `1.2.3` (exact), `1.2`, `1` (the newest of the major version, which keeps the map
format) and `latest`. `docs guide|recipes|method|index` prints a document; `--llm-help`
prints the guide for agents.

With Claude Code, install the plugin and ask for a map in your own words, or run a workflow
(`/pplot-map`, `/pplot-scenario`, `/pplot-review`, `/pplot-update`):

```text
/plugin marketplace add wlame/pplot
/plugin install pplot@pplot
```

The plugin (`plugins/pplot`) has one skill that knows how to run the image and where the
docs are, four commands for the workflows, and a wrapper script. It takes the documents from
the image, so its advice always matches the version that runs. `just image` builds the image
locally as `pplot:local`; set `PPLOT_IMAGE=pplot:local` to let the plugin use it.

## Writing a map

Two JSON Schemas describe the formats: `schemas/pplot-source.schema.json` for the YAML
files you write, and `schemas/pplot-map.schema.json` for the compiled JSON. Start a YAML
file with `# yaml-language-server: $schema=<path to the source schema>` and an editor with
the YAML language server completes fields and marks mistakes while you type. The compiler
reports unknown fields too, so a misspelt field (`retuns`) never goes unnoticed.
`just schemas` writes the files again after the format changes.

The full reference, with rules for good maps, is [docs/guide.md](docs/guide.md). It is
written so that a coding agent can build a correct map from it alone.
[docs/recipes.md](docs/recipes.md) has recipes for the common diagrams: service
architecture, call graph, data flow, request sequence, data model, network, codebase
structure, events, ownership and health, a change or migration, the lifecycle of an
entity, and a system context in the C4 style. Each one has a complete example. [docs/describing-systems.md](docs/describing-systems.md) is the method
for mapping a real system: a plan to write first, where each fact comes from, the
workflow, proposals for common kinds of systems, and instructions to give an agent.
[llms.txt](llms.txt) lists these documents for AI tools.

A map is one or more YAML files. The root file may include others, so that each team can
own the file of its part.

```yaml
# pplot.yaml
pplot: 1
title: Online shop
include:
  - file: services/orders.yaml # relative to this file
    under: shop # the included nodes become children of this node
kinds:
  saga: { extends: class, mark: triangle }
nodes:
  - id: shop
    kind: area
    label: Online shop
    children:
      - { id: gateway, kind: service, label: API gateway }
      - id: kafka
        kind: queue
        children:
          - { id: order-events, kind: topic }
links:
  - from: shop/gateway
    to: shop/orders/web/OrderController
    kind: calls
    label: POST /orders
```

```yaml
# services/orders.yaml
pplot: 1
nodes:
  - id: orders
    kind: service
    summary: Creates and tracks orders.
    children:
      - id: web
        kind: module
        children:
          - { id: OrderController, kind: class }
links:
  - from: orders/web/OrderController # relative to the node this file is included under
    to: /shop/kafka/order-events # a leading slash counts from the top
    kind: publishes
```

Rules:

- A node's `id` is local: unique among its siblings, using letters, digits, `_`, `.`, `-`.
  Its full id is the path from the top, joined by `/`.
- Card data, all optional. A card shows more of it as it gets larger:
  `subtitle` (a second line, for example a technology), `badge` (a short value at the right
  of the title, with `badgeTone` for its colour), `bar` (coloured parts for proportions:
  `bar: [{ value: 14, tone: teal }, { value: 3, tone: amber }]`), `stats` (footer counters:
  `stats: { endpoints: 12, team: orders }`). A container also shows how many items it holds
  and a preview list of the first ones.
- `tags` on a node or a link (for example `tags: [team/payments, storage]`) appear in the
  map key. A "/" makes a tree: `team/payments` lies below `team`, and choosing `team` also
  chooses everything below it. See "Tags and scenarios" below.
- Some kinds have their own shape: a `database` has a lid, a `table` a header band and its
  `fields` as rows (`fields: { id: uuid, total: numeric }`), a `file` a folded corner and a
  file-type chip, a `topic` strongly rounded corners, an `external` item a dashed border. A
  kind of your own can take a shape: `view: { extends: table }` or `shape: pill`.
- Node fields: `id`, `kind`, `label` (defaults to the id), `summary` (shown on the card when
  there is room), `doc` (longer text for the detail panel), `url`, `tags`, `weight` (relative
  size; 4 doubles the card's width), `layout`, `lane`, `children`, `instanceOf` (this node
  is a running copy of another node, such as a service on a host; it takes the label, kind,
  subtitle and summary of the original, and the detail panels of the two lead to each other).
- Indications on a card: `status: ok | warn | error | off` is a coloured dot after the title
  that stays visible on a card too small for text. `owner: Orders team` (or `{ name,
  initials, url }`) is a chip with initials in the footer; the name, as a link when a `url`
  is given, is in the detail panel. A part of a `bar` can have a `label`
  (`{ value: 14, tone: teal, label: passed }`), shown in the tooltip and the detail panel.
- Lanes: give the children of a container a `lane` (`lane: Services`), and the container
  shows one named band per lane with its cards inside. `layout: { lanes: [Edge, Services,
  Data] }` sets the order; `direction: down` makes the lanes rows.
- Link fields: `from`, `to`, `kind`, `label` (the caption on the arrow), `protocol`,
  `description` (comments), `payload` (an example of what is sent: text, or any YAML or JSON
  value, shown as formatted JSON), `weight`, `tags`, `step` (the place of the link in the
  order of a scenario), `returns` (what comes back to the caller), `async` (the caller does
  not wait), `when` (the case in which the link happens: shown as `[case]` on the arrow, and
  pickable in the map key), `event` and `action` (for state machines), `fromEnd` and `toEnd`
  (short texts beside the ends of the arrow, such as `0..*` and `1` for a reference), `meta`
  (any other data).
- `linkKinds: { publishes: { line: dashed, head: open } }` gives the arrows of a link kind
  their own look: `line` solid, dashed or dotted, `head` filled, open or none. Without it, a
  single link with `async: true` is dashed with an open head.
- Built-in kinds: `group`, `area`, `service`, `database`, `table`, `queue`, `topic`,
  `module`, `class`, `function`, `external`, `note`, `folder`, `file`, `network`, `host`,
  `port`, for state machines `state`, `initial`, `final`, `choice` (the last three are
  drawn as a dot, a ring and a diamond), and for the C4 model `person` and `system`. A custom kind sets `extends`, `mark` (`square`, `circle`, `diamond`, `triangle`,
  `bar`), `tone` (`teal`, `amber`, `purple`, `blue`, `coral`, `gray`) and `surface`
  (`card`, `tint`).
- There are no coordinates. A container whose children are linked is laid out in layers
  along the links; otherwise in a grid. The flow direction and the length of the layers are
  chosen so that the picture fits the container. Hints, per container:
  `layout: { direction: right | down }`, `layout: { strategy: grid, columns: 3 }`. The order
  in which you write the children is the order used for ties.
- Sizes follow content. A container with more inside gets a larger card, up to twice the
  width of a plain card. The size grows in steps (one per doubling of the content), so a
  small edit rarely changes it. A `weight` you write always wins.
- Cards sit close together. The space between two layers depends on how many arrows run
  through it: a quiet gap is narrow, a busy one is wider, so its arrows can run side by side.
- A long flow (five or more layers) may continue in a second band, like text on a new line,
  when that fits the container better.
- A container keeps a normal size among its neighbours. Its content is drawn smaller inside
  it, and zooming provides the room.

The compiler reports every problem with the file it is in: duplicate ids, unknown link
ends, include cycles, files outside the map's folder, unknown kinds.

## Tags and scenarios

Tags need no declaration. Declare them at the top of a map file to give them a label, a
description and an order in the map key:

```yaml
tags:
  - id: team
    label: Teams
    children:
      - { id: payments, label: Payments team }
  - id: scenario
    label: Scenarios
    children:
      - id: pay
        label: Customer pays
        description: From the page to the bank.
        steps: # the calls of the scenario, in order
          - { from: shop/web, to: shop/api, label: POST /pay }
          - { from: shop/api, to: shop/bank, kind: calls, label: charge }
```

Each entry of `steps` is a link, written where the scenario is described. It gets the tag
(`scenario/pay`) and its step number from its place in the list. A link written under
`links:` can join a scenario too: `tags: [scenario/pay]` and `step: 3`.

When the reader picks tags in the map key:

- tags that are only on nodes keep those nodes bright, with the arrows between them;
- a tag that is on links keeps exactly those links bright, with their ends. The arrows show
  the step numbers, and the map key lists the steps in order. Clicking a step flies to it.
  "Show as a sequence" replaces the map with a sequence diagram of the scenario:
  participants from the left to the right, time from the top to the bottom. It opens at
  the service level; "More participants" shows the exact classes and tables, in a box per
  service. A step with `returns: <text>` gets a dashed return arrow, placed after the calls
  that the callee makes itself. A step with `async: true` (a message to a queue or topic)
  has an open arrow head, and what follows from it does not delay the return. A narrow bar
  on a lifeline shows how long a participant is busy with a call. An entry of `steps` can be
  a block, `{ block: optional | loop | parallel | alternative, label, steps }` (or
  `branches: [{ label, steps }]`), drawn as a frame around its steps.

Tags are one tree for the whole map. A file that is included under a node keeps its tag
names as they are written; only node references follow the mount point.

## Colours and themes

Every colour of the map and of its panels is a CSS variable. Set the ones you want on the
element, or on any element around it:

```css
pplot-map {
  --pplot-accent: #d6336c;
  --pplot-background: #fffdf8;
  --pplot-font: "Inter", sans-serif;
}
```

The map has a light and a dark look. By default it follows the system. The `theme`
attribute fixes it: `<pplot-map theme="dark">` or `theme="light"`. A variable that you do
not set keeps the default of the look in force, so a theme of your own is a choice of the
look plus the variables that differ:

```css
pplot-map.blueprint {
  --pplot-background: #0b2540;
  --pplot-surface: #103358;
  --pplot-border: #3f6fa3;
  --pplot-text: #eaf3fc;
  --pplot-accent: #ffd166;
  --pplot-font: ui-monospace, Menlo, monospace;
}
```

```html
<pplot-map class="blueprint" theme="dark" src="map.json"></pplot-map>
```

| Variable                | Light       | Dark          | What it colours                                               |
| ----------------------- | ----------- | ------------- | ------------------------------------------------------------- |
| `--pplot-background`    | `#F6F4EF`   | `#1F1E1C`     | Behind the map and behind the sequence view.                  |
| `--pplot-surface`       | `#FFFFFF`   | `#2B2A27`     | Cards, panels, menus and pills.                               |
| `--pplot-border`        | `#D8D4CA`   | `#45433E`     | Borders of cards, panels and buttons.                         |
| `--pplot-border-strong` | `#A8A59B`   | `#7A776E`     | Border of the card under the pointer.                         |
| `--pplot-text`          | `#2C2C2A`   | `#ECEAE3`     | Titles and main text.                                         |
| `--pplot-text-muted`    | `#5F5E5A`   | `#A8A69D`     | Summaries, captions and secondary text.                       |
| `--pplot-text-faint`    | `#8A877E`   | `#8F8C83`     | Counts and switched-off filters.                              |
| `--pplot-accent`        | `#2F6FD0`   | `#6FA8F5`     | Selection, highlighted arrows and links in the panel.         |
| `--pplot-accent-soft`   | `#E6F1FB`   | `#10263B`     | Background of a tag that is in focus.                         |
| `--pplot-link`          | `#77736A`   | `#9A978E`     | Arrows that are not highlighted.                              |
| `--pplot-hover`         | `#F1EFE8`   | `#3A3935`     | Hovered list entries, filter chips and code blocks.           |
| `--pplot-focus`         | `#378ADD`   | `#378ADD`     | The outline of the element that has the keyboard focus.       |
| `--pplot-font`          | system font | system font   | The font family of all text.                                  |
| `--pplot-font-size`     | `13px`      | `13px`        | Text size of the panels; smaller text is a share of it.       |
| `--pplot-radius`        | `8px`       | `8px`         | Corner radius of panels, menus, buttons and the search box.   |
| `--pplot-space`         | `12px`      | `12px`        | Distance from the border to the controls; gaps are 2/3 of it. |
| `--pplot-shadow`        | soft shadow | darker shadow | Shadow under the controls and panels; `none` is flat.         |
| `--pplot-ground`        | `dots`      | `dots`        | The ground texture: `dots`, `grid`, `cross` or `none`.        |
| `--pplot-ground-color`  | `#D6D1C3`   | `#3B3935`     | The marks of the ground texture.                              |
| `--pplot-ground-size`   | `24`        | `24`          | Smallest distance between two marks, in pixels (8 to 200).    |
| `--pplot-status-ok`     | `#2E9D57`   | `#46B870`     | The status dot of an item that is OK.                         |
| `--pplot-status-warn`   | `#D9960F`   | `#EDB02E`     | The status dot of an item with a warning.                     |
| `--pplot-status-error`  | `#D64533`   | `#F0624F`     | The status dot of an item with an error.                      |
| `--pplot-status-off`    | `#9A978E`   | `#77746C`     | The status dot of an item that is off.                        |
| `--pplot-tone-teal`     | `#1D9E75`   | `#1D9E75`     | Kind marks with the tone teal (services).                     |
| `--pplot-tone-amber`    | `#EF9F27`   | `#EF9F27`     | Kind marks with the tone amber (queues, topics).              |
| `--pplot-tone-purple`   | `#7F77DD`   | `#7F77DD`     | Kind marks with the tone purple (databases).                  |
| `--pplot-tone-blue`     | `#378ADD`   | `#378ADD`     | Kind marks with the tone blue (code).                         |
| `--pplot-tone-coral`    | `#D85A30`   | `#D85A30`     | Kind marks with the tone coral (files, hosts).                |
| `--pplot-tone-gray`     | `#888780`   | `#888780`     | Kind marks with the tone gray (groups, notes).                |
| `--pplot-tint-teal`     | `#E1F5EE`   | `#0B2B24`     | Tinted areas and bands with the tone teal.                    |
| `--pplot-tint-amber`    | `#FAEEDA`   | `#33240C`     | Tinted areas and bands with the tone amber.                   |
| `--pplot-tint-purple`   | `#EEEDFE`   | `#24223F`     | Tinted areas and bands with the tone purple.                  |
| `--pplot-tint-blue`     | `#E6F1FB`   | `#10263B`     | Tinted areas and bands with the tone blue.                    |
| `--pplot-tint-coral`    | `#FAECE7`   | `#38190F`     | Tinted areas and bands with the tone coral.                   |
| `--pplot-tint-gray`     | `#EFEDE6`   | `#262523`     | Tinted areas, lane bands and plain areas.                     |

The ground behind the map has a quiet texture that moves and grows with the map, so that
panning and zooming are felt where no card is in sight. `--pplot-ground` chooses the
pattern, `--pplot-ground-color` its colour (keep it close to the background), and
`--pplot-ground-size` the spacing. The spacing on screen stays between that size and
twice that size at any zoom: while you zoom in, a finer level of marks fades in.

The element reads the variables when it is connected, when the system switches between
light and dark, and when its `theme`, `class` or `style` attribute changes. After any other
change (for example a stylesheet that is added later), call `map.refreshTheme()`.
`map.getTheme()` returns the colours in force. The demo page has a theme menu with two
example themes ("Blueprint" and "High contrast"); they are made only of these variables.

Four variables are sizes, not colours: `--pplot-font-size` (the text of the panels; the
smaller and larger text follows it), `--pplot-radius` (the corners of every box and
button), `--pplot-space` (the distance between the controls and the border of the map) and
`--pplot-shadow` (under every box that floats over the map; `none` gives a flat look).

### Where the controls are

The controls never cover each other. They share one layer over the map, with fixed places:

- top left: the toolbar, with the search box, the menu of perspectives and, below them, the
  breadcrumb line;
- top right: the detail panel of the selected item. It gets only the height that the
  buttons below it leave;
- bottom left: the map key and filters;
- bottom right: the buttons, and beside them the minimap or the list of keys (one at a
  time).

On a narrow element (600 pixels or less) the panel moves below the toolbar and takes the
full width, and the map key moves above the buttons. A label that names an off-screen end
of an arrow slides along the edge of the view until no control covers it.

The panels can also be styled as parts: `pplot-map::part(toolbar)`, `::part(panel)`,
`::part(legend)`, `::part(outline)`, `::part(search)`, `::part(perspectives)`, `::part(processes)`, `::part(reach)`,
`::part(breadcrumbs)`,
`::part(minimap)`, `::part(help)`, `::part(controls)`, `::part(tooltip)`,
`::part(sequence)`, `::part(paths)`, `::part(matrix)`.

## Perspectives

A perspective is a prepared way to look at the map: tags in focus, link kinds shown, which
arrows are drawn (`arrows: all | processes | none`), the node the view starts on, and
whether a scenario opens as a sequence. The reader picks one
from a menu at the top.

```yaml
perspectives:
  - { id: overview, label: Overview }
  - { id: checkout, label: Checkout, tags: [scenario/pay], sequence: true }
  - { id: data, label: Data, only: [reads, writes], focus: shop/orders-db }
```

`hide: [uses]` switches kinds off; `only: [...]` shows only the listed kinds. A page can
start on a perspective (`<pplot-map perspective="data">`) and switch with
`map.showPerspective("checkout")`. The demo keeps it in the URL: `?map=…&p=data`.

## Settings

Every tuning number of the viewer is a setting with a default and a permitted range: when a
container opens, the gaps of the layouts, how many arrows are drawn, text sizes, the length
of animated moves, and more. Print all of them, with their meaning, as a ready settings file:

```bash
just pplot config
```

Settings can be changed in three places. A later place wins over an earlier one:

1. the `config:` section of the root map file;
2. a settings file given to the compiler: `just pplot compile map.yaml --out=map.json --config=settings.yaml`;
3. the `config` property of the element: `map.config = { arrows: { maxQuiet: 80 } }`.

```yaml
pplot: 1
config:
  detail: { openStart: 0.3, openEnd: 0.5 } # containers open later
  arrows: { maxQuiet: 80 } # more arrows at the overview
  layout: { cardGap: 0.25 } # more room between cards
```

Anything left out keeps its default. A value that cannot be used is reported as a warning
and skipped. `getConfig()` on the element returns all settings in force.

## Using the viewer

```html
<script type="module" src="pplot/dist/define.js"></script>

<pplot-map id="map" src="map.json" style="height: 600px"></pplot-map>

<script type="module">
  const map = document.getElementById("map");
  map.addEventListener("node-select", (event) => console.log(event.detail.id));
  map.addEventListener("data-error", (event) => console.error(event.detail.problems));
</script>
```

The compiled map is plain JSON and can also be assigned directly: `map.data = { version: 1,
nodes: [...], links: [...] }`. In that form every node carries its full `id` and its
`parentId`. A map without a stored layout is laid out when it loads.

| Member                                                               | Description                                                                            |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `data`                                                               | Property. The map to show, or `null`.                                                  |
| `src`                                                                | Attribute and property. URL of a compiled map.                                         |
| `status`                                                             | Read-only: `empty`, `loading`, `ready` or `error`.                                     |
| `selected`                                                           | Read-only. Id of the selected node, or `null`.                                         |
| `fit()`                                                              | Shows the whole map.                                                                   |
| `zoomBy(factor)`                                                     | Zooms about the centre of the view.                                                    |
| `flyTo(id)`                                                          | Flies to a node. Resolves when the move ends or is interrupted.                        |
| `up()`                                                               | Flies one level up.                                                                    |
| `select(id)`                                                         | Selects a node, or nothing with `null`.                                                |
| `getViewState()` / `setViewState(state)`                             | Saves and restores the view as small plain data.                                       |
| `getFilters()` / `setFilters(filters)`                               | Reads and sets the filters: `{ hiddenKinds, tags, conditions, rules, arrows }`.        |
| `showSequence()` / `hideSequence()`                                  | Shows the scenario in focus as a sequence diagram; goes back to the map.               |
| `exportSequence()`                                                   | The sequence of the scenario in focus as SVG text, with its colours; null without one. |
| `showPaths(id?)` / `hidePaths()`, `pathsOpen`, `exportPaths()`       | Shows the lanes of a container as paths; goes back; the picture as SVG text.           |
| `showMatrix(id?)` / `hideMatrix()`, `matrixOpen`, `exportMatrix()`   | Shows the links inside a container as a matrix; goes back; the picture as SVG text.    |
| `showReach(reach)` / `hideReach()`, `reach`                          | Asks what a node reaches, or for the path to another node; ends it; the question.      |
| `showPerspective(id)`, `perspective`, `perspectives`                 | Switches to a perspective of the map; the one in use; all of them.                     |
| `find(text, limit?)`                                                 | Returns the ids of items whose label or id contains the text, best matches first.      |
| `no-animation`                                                       | Attribute. Camera moves are instant.                                                   |
| `controls="none"`, `panel="none"`, `tooltip="none"`, `search="none"` | Attributes. Hide the buttons, the detail panel, the tooltip or the search box.         |
| `link-style="curved"`                                                | Attribute. Draws bowed arrows instead of right-angle ones.                             |
| `perspective="<id>"`                                                 | Attribute. The perspective the map starts with. `perspectives="none"` hides the menu.  |
| `processes="none"`                                                   | Attribute. Hides the bar of arrow modes and processes.                                 |

Events (all bubble and cross shadow boundaries): `node-select`, `link-select`, `node-hover`,
`view-change`, `filter-change`, `data-error`. They report what the reader did. Calling a method or setting a property does
not fire `node-select` or `view-change`, so a page that reacts to events cannot loop.

`link-select` fires when the reader clicks an arrow. `event.detail` has `from` and `to` (the
two nodes the arrow joins on screen; for a merged arrow these are containers) and `links`
(every link behind the arrow, as written in the map, including `meta`). Put any extra data
for a link in its `meta`; the detail panel shows it as plain text.

The element never changes the page URL. `demo/index.html` shows how a page keeps the view
in the URL with `view-change`, `getViewState` and `setViewState`.

All text in a map is treated as untrusted. It is drawn as text only, never as markup, and a
node's `url` becomes a link only when it is a web address.

## Project layout

- `packages/pplot/src/core/`: pure logic with no browser access (validation, layout,
  camera math, level of detail, links). It is tested without a browser.
- `packages/pplot/src/viewer/`: the browser layer (drawing, input, the element).
- `packages/pplot-cli/`: the compiler. It needs the Bun runtime.
- `samples/`: map sources. `demo/`: the demo page. `scripts/`: build, dev server, and the
  static demo site. A new folder in `samples/` and a new recipe in `docs/recipes.md` are
  in the demo's menu without further changes (`scripts/demo-maps.ts`).

The FTGO sample describes the
[FTGO application](https://github.com/microservices-patterns/ftgo-application)
(Copyright Eventuate, Inc., Apache License 2.0). All names in it come from that repository.

## License

MIT
