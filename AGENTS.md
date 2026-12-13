# pplot: notes for coding agents

pplot shows a tree of nested items with links between them as one zoomable map on a
canvas. Read `README.md` first for what a user sees and for the map format.

To write a map (not to change the code), start at `llms.txt`. `docs/guide.md` is the
complete reference of the format, with rules and a checklist. `docs/recipes.md` has one
recipe per kind of diagram (architecture, call graph, data flow, sequence, data model,
network, codebase, events, ownership and health, change, lifecycle, C4 context).
`docs/describing-systems.md` is
the method: plan, evidence, workflow, proposals per kind of system. Keep all three true
when the format changes: `packages/pplot-cli/test/guide.test.ts` compiles every complete
example and checks the settings list and the kinds, and `schema.test.ts` checks every
complete map in the docs against the source schema.

## Core ideas

- **Containment tree.** Every item is a node. Nodes nest. A node with children is a
  container. Several top-level nodes sit under an invisible root (`ROOT = -1`).
- **Nodes are addressed by index.** `MapIndex` (`core/tree.ts`) turns the flat node list into
  typed arrays. Hot code uses a node's position in the list, not its string id.
- **Fractions, never coordinates.** A layout stores each node's rectangle as fractions (0 to
  1. of its parent's rectangle (`LayoutTable.rects`, four numbers per node). Every card has
     the same width-to-height ratio (`CARD_RATIO`). A node's shape never depends on where its
     parent puts it, so each container's layout is independent of all others.
- **Anchor camera.** The camera (`core/camera.ts`) stores where one node, the anchor, sits
  on screen. After every move the anchor is re-chosen as the deepest node covering the view.
  This keeps every number given to the canvas viewport-sized. The canvas uses 32-bit floats;
  absolute coordinates break a few levels deep.
- **Openness.** `openness(width, height, viewport)` in `core/detail.ts` is a pure function of
  on-screen size, from 0 (closed card) to 1 (open frame). It has no memory. Drawing, hit
  testing and links all derive from it. Children fade in during the later part of the
  opening (`childVisibility`).
- **Presence and stand-ins.** For links (`core/links.ts`), each node has a presence: how much
  it is what the reader sees at its place. A link is drawn between the present ancestors of
  its two ends, with the product of the presences as its strength. Links with the same pair
  of stand-ins merge into one arrow with a count.
- **Size by content.** Without a written `weight`, a node's weight is `contentWeight(inside)`
  (`core/layout/compute.ts`): it grows by 0.5 per doubling of the nodes inside, up to 4. The
  steps keep layouts stable under small edits. Adding a node never changes the inner layout
  of another container, but it can change the size of its ancestors when a step is crossed.
- **The centre of the view.** `core/centre.ts` defines the centre: the view without 15% along
  each border. Rules that must not react to things near the screen edge use it. Arrows that
  touch the centre win the places among the arrows drawn without a focus, their pills are
  placed before those of other arrows, and a pill prefers a position inside the centre.
- **Settings are a table.** `core/config.ts` holds every tuning number with its default,
  range and one line of documentation (`CONFIG_RULES`). `resolveConfig(...layers)` builds the
  settings in force: defaults, then the map's `config`, then the host page's `config`
  property. Add a new tuning number there, not as a constant in a module. Functions take
  their section of the settings as a parameter with the defaults as fallback. Internal
  tolerances and numbers that define the card shape (`core/geometry.ts`) stay constants.
- **Tags are a tree by their names.** A tag is a path (`scenario/checkout`); `core/tags.ts`
  builds the tree from declared tags (`tags` at the top of the map) and from every tag in
  use. Choosing a tag covers the tags below it. Tags on nodes mark a set of nodes. Tags on
  links mark a path: then only arrows with a marked link are bright (`LinkGroup.marked`),
  and a link's `step` number is shown on its arrow and in the list of steps.
- **Shapes decorate, they do not replace.** A kind has a `shape` (`CardShape` in
  `core/types.ts`). The body of every card stays a rounded rectangle, so text layout, arrow
  ends and hit testing are the same for all shapes; a shape adds a lid, a header band, a
  folded corner, larger corner radius or a dashed border, and fades while a container opens.
  File-type chips come from the table in `core/filetypes.ts`. To add a shape: the type, the
  `SHAPES` set in `core/kinds.ts`, and its drawing in `viewer/render.ts`.
- **The sequence view is a second picture of the same data.** `core/sequence.ts` turns the
  marked, numbered links into participants and ordered steps, optionally raised to a level
  (`maxDepth`). It also decides the rows: a link with `returns` gets a return row where the
  callee's work ends (`placeReturns`; a link with `async` does not extend that work), and
  participants below the overview level are grouped by their container at that level.
  Activation bars (`placeActivations`) use the same rule as the returns (`workEnd`).
  Blocks are stored on the tag by step range (`TagDef.blocks`, written as `block:` entries
  in `steps`); `placeBlocks` maps them to rows, counting only steps whose link carries the
  tag, since two scenarios can share step numbers. The view gives rows extra room above a
  block's first row and branches (`rowPositions`), so row positions are not uniform.
  One build path serves the view, the "Download SVG" button and `pplot sequence`:
  `scenarioSequence` (core) gives the sequence and blocks for a set of tags,
  `describeSequence` the texts, and `buildSequenceView` writes through `SvgNode`, which is
  a DOM element in the viewer and an `SvgText` (`viewer/svg-text.ts`, escaped markup) for a
  file (`viewer/sequence-export.ts`). The style rules of the picture come from
  `sequenceCss`: the element fills them with its CSS variables, a file with the colours. `viewer/sequence-view.ts` draws them as SVG in an overlay
  (`part="sequence"`), not on the canvas: the picture scrolls, its text is real text, and
  its items take keyboard focus. All text goes in through `textContent`.
- **The paths view is a second picture of a lanes container.** `core/paths.ts` turns a
  container with at least two lanes into columns (the lanes), items (its direct children)
  and edges (links between children of different lanes, raised to the children and read
  from the earlier lane to the later one); `pathsThrough` gives what lies on a path through
  one item, upstream and downstream. `viewer/paths-view.ts` draws it through `SvgNode`,
  like the sequence: text and curves, no boxes, with the highlight done by classes that
  `paint` sets (pointing wins over the kept item). `paths-export.ts` gives the file. The
  element keeps the container and the kept item (`#pathsNode`, `#pathsPinned`); the view
  and the sequence view exclude each other. `ViewState.paths` and a perspective's `paths`
  open it; the key is `L`.
- **The outline is a panel over the same data.** `core/outline.ts` gives the rows
  (`outlineRows`: folds and a name filter), the links that cross each node's border
  (`crossingCounts`, once per map) and the arcs of a row (`rowLinks`: each other end goes to
  its nearest shown row, the stand-in rule of the map). `viewer/outline-view.ts` draws the
  panel; the element keeps the folds, the filter and the focused row, follows the selection
  and the location path, and shares the map key's grid area with it (one or the other).
- **Arrow looks.** `core/link-kinds.ts` reads a map's `linkKinds` (line and head per link
  kind) and picks the look of an arrow (`linkStyleOf`): its kind's style, else the async
  look for a single message, else plain. The element keeps the styles in the scene and
  `drawLinks` applies them (dash pattern, open or no head).
- **Symbols and loops.** Kinds with a shape in `SYMBOL_SHAPES` (`dot`, `ring`, `diamond`:
  the pseudo-states `initial`, `final`, `choice`) are drawn as a symbol in place of a card
  (`drawSymbol` in `render.ts`). `symbolBox` (`core/geometry.ts`) is the one box of the
  symbol: the drawing and the arrow ends (`LinkFrame.symbolShape`, `rectOf` in
  `render-links.ts`) both use it. A link from a node to itself is kept by `buildLinks` and
  grouped only while the node itself is present; `selfLoop` gives its corner points, and
  `separateLanes` leaves loops alone. The layout ignores loops (`siblingLinks`).
- **Conditions are a third filter.** A link's `when` (`core/conditions.ts`) is listed in the
  map key; chosen conditions mark their links like scenario tags do, and the element joins
  both marks (`#applyFilters`). `MapFilters`, the saved view and perspectives carry
  `conditions`. `linkCaption` is the one caption rule (label or event, `[when]`, `/ action`)
  for arrows, the sequence view and the panel. `flowProblems` (`core/layout/lanes.ts`)
  reports links against `layout.flow: forward`; it works on ids, so `validateMap` runs it.
- **Copies of a node.** A node with `instanceOf` is a running copy of another node (C4
  deployment). The compiler resolves the reference like a link end and fills the copy's
  missing label, kind, subtitle, summary, doc, url and owner from the original;
  `validateMap` reports `bad-instance`. The element keeps the copies of each node in the
  scene (`instancesOf`) for the panel's "Instance of" and "Runs as" lists. It is not a link
  and draws no arrow.
- **Arrow modes and processes.** `core/arrows.ts`: a process is a tag that links carry
  (`processesOf`), and the arrow mode (`all`, `processes`, `none`) decides which links
  `groupLinks` may use (`drawnLinks`, passed as `LinkFilter.drawn`). Left-out links are
  removed before grouping and routing, so they take no ports and no lanes; "dimmed" is a
  different thing (the mode `all` with a focus). The selected node keeps its own links in
  every mode. The element caches the mask (`#drawn`) by mode, marks and selection.
  `viewer/process-bar.ts` is the toolbar part `processes`; the chosen processes are the
  tags in focus, the same state as the map key. `MapFilters`, the saved view and
  perspectives carry `arrows`; the map's own default is the top-level `arrows` field.
- **Rules are data in the map, checked in one place.** `core/rules.ts` reads `rules`
  (`readRules`: `deny`, `layers` or `cycles`, with selectors `kind`, `tag`, `id`, `not`
  that hold for a node or a container around it) and finds the links that break them
  (`checkRules`, on the plain lists, like `flowProblems`; `cycles` reuses the groups of
  the matrix). `validateMap` reports each break as the warning `rule-broken`, never as an
  error, so the map stays usable and the reader can see the break. The compiler counts the
  breaks of rules with `severity: error` (`CompileResult.brokenRequired`); `pplot compile`
  still writes the map and exits with 1, and `pplot check` does the same without writing.
  In the element the rules are one more filter (`MapFilters.rules`, `#rules`): the map key
  lists them with their counts, a chosen rule marks its links like a condition
  (`marksOfRules`), and the panel of an arrow names the rules its links break
  (`scene.brokenBy`). A sample may break a rule on purpose, never one with
  `severity: error`.
- **The matrix is a third picture, of any container with linked children.**
  `core/matrix.ts` (`dependencyMatrix`) counts the links between the direct children of a
  container (raised to the children, like the paths), orders the children by use (the
  groups of children that lead to each other come from Tarjan's algorithm, then a
  topological order with the written order as the tie-break) and marks the cells inside
  one group as `cyclic`. `viewer/matrix-view.ts` draws it through `SvgNode`;
  `matrix-export.ts` gives the file. The element keeps the container (`#matrixNode`); the
  sequence, the paths and the matrix exclude each other (`#covered`). A cell leads back to
  the map as a selected arrow (the pair of the two children). `ViewState.matrix` and a
  perspective's `matrix` open it; the key is `X`. The top level has no matrix.
- **Reach is a question that needs no tag.** `core/reach.ts` answers "what does this node
  lead to and what leads to it" (`answerReach`: two breadth-first walks, `walkDown` and its
  exact mirror `walkUp`) and "how does this get to that" (`pathBetween`). An end of a link
  counts for its node and everything inside it, never for the containers around it. The
  answer is a set of nodes and links in the shape of the tag marks (`marksOfReach`), so
  the element only swaps the marks (`#marks`: the question, else the tags): dimming,
  `LinkGroup.marked`, step numbers and the arrow mode work as for a scenario. A question
  draws its arrows in the mode `none` too. `viewer/reach-bar.ts` is the toolbar part
  `reach`. While the reader chooses the other end of a path (`#pathFrom`), the next chosen
  node goes to `#takePathEnd` and is not selected. `ViewState.reach` and a perspective's
  `reach` carry the question as a `ReachDef`.
- **Search properties are a table.** `SEARCH_PROPERTIES` in `core/search.ts` maps a name
  (`kind`, `tag`, `owner`, `status`, `in`, `lane`) to the test of one node. A word
  `name:value` with a known name is a property; every other word is text. The search box,
  the outline's filter and `find()` all go through `findNodes`.
- **Perspectives are presets, not modes.** `core/perspectives.ts` reads the `perspectives`
  of a map into checked records. Using one sets the same state a reader can set by hand:
  the filters, the sequence, and the node the view starts on. The element only remembers
  its id (`perspective`), and forgets it when a filter is changed by hand.
  `#stepPerspective` goes to the next or the previous one (keys `.` and `,`, and the two
  buttons in the part `perspectives`); `#markPerspective` also fills the toolbar part
  `caption` with the place and the description of the one in use.
- **Colours are tokens.** `viewer/theme.ts` has one table (`THEME_TOKENS`): each token has a
  CSS custom property (`--pplot-accent`), a light and a dark default. `themeCss()` turns the
  table into the rules that feed the panels' stylesheet (as inner properties `--_accent`),
  and `readTheme()` into the `Theme` object for the canvas, which reads the page's values
  with `getComputedStyle`. Never write a colour in `element.ts` or in drawing code; add a
  token. A test fails when the stylesheet contains a colour outside the tokens.
- **The ground texture has levels.** `core/ground.ts` gives two levels of marks per frame,
  fixed to the map's top-left corner; the finer one fades in while the reader zooms, so the
  spacing on screen stays in one range at any depth. Pattern, colour and spacing are theme
  tokens (`--pplot-ground`, `-color`, `-size`). It is left out when the corner is too far
  away to be known to a fraction of a pixel. An open tinted area covers the ground with its tint, so
  `drawGround` draws the marks again inside it (clipped to the area, at the strength of
  the opening); plain frames fade instead.
- **The centre item, breadcrumbs and minimap are derived every frame.** After drawing,
  `#updateLocation` finds the node under the middle of the view (`hitTest`; on bare ground
  the container the view is in, `locationOf`) and rebuilds the breadcrumb line only when the
  path changed. `#drawMinimap` draws `scene.minimap` (node places in shares of the whole
  map, `core/minimap.ts`, made once per map) and the frame of the view on a second, small
  canvas. The main canvas must stay the first canvas in the shadow tree: tests find it so.
  Each separator of the line is a button that opens `viewer/crumb-menu.ts`: columns side
  by side, one per level (not nested fly-outs, which a scrolling list would cut off). The
  menu stops its arrow keys from reaching the map's own key handler.
- **The controls share one layer.** `#buildChrome` in `element.ts` puts every control into
  one CSS grid with named areas (`.chrome .frame`): toolbar (search, perspectives,
  breadcrumbs) and panel at the top, map key and the corner (list of keys or minimap, and
  the buttons) at the bottom. The layer is a size container, so a container query switches
  to one column on a narrow element. Give a grid item a fixed width with
  `max-inline-size: 100%`, never a percentage width: the grid sizes its `auto` column from
  the item and would fall back to its longest text. Each frame, `#coveredBoxes` measures
  the visible controls, and `moveClear` (`core/clearance.ts`) slides edge labels out from
  under them. Sizes of the controls are tokens too (`--pplot-radius`, `-space`,
  `-font-size`, `-shadow`); the stylesheet has no pixel radius or font size of its own.
- **Card indications.** `core/status.ts` has the four states and the owner helpers. The
  status dot is drawn after the title, and alone in the middle of a card that shows no
  title (`drawLoneStatus`). Its colours are theme tokens (`--pplot-status-ok` and so on).
  A colour never stands alone: the tooltip, the panel and the tree for screen readers say
  the state in words.
- **Layout per container.** A strategy (`core/layout/strategy.ts`) arranges the direct
  children of one container in its own units; `computeLayout` fits the result into the
  container without stretching. `grid` is used without links between the children,
  `layered` with them, and `lanes` when children have a `lane` (`core/layout/lanes.ts`).
  `tree` (`core/layout/tree.ts`) is only used when written: it turns the sibling links
  into branches (`treeParents`) and centres each parent over its children.
  A layout stores only the rectangles of the cards, so the lane bands are worked out from
  them when drawing (`laneBands`); the strategy returns one extra rectangle, the room it
  needs, so that the title strips of the lanes fit into the container.

- **Distribution: an image and a plugin.** The `Dockerfile` bundles the command
  (`cli.ts`, with the documents inside: `documents.ts` imports them as text) and the viewer
  (`pplot-viewer.js`, which `--html` uses when it lies next to the command). `just image`
  builds it locally; `.github/workflows/release.yml` publishes `ghcr.io/wlame/pplot` for
  amd64 and arm64 when a version tag is pushed. The Claude Code plugin is
  `plugins/pplot` (skill, four commands, a wrapper that runs the image), listed by the
  marketplace in `.claude-plugin/marketplace.json`. The plugin has no version field: it
  pins the image's major tag and reads the documents from the image. `test/plugin.test.ts`
  checks every command line written in the plugin against `checkArgs`.
  The plugin is installed from `main`, the image from the latest release: change the
  plugin's text to use a new command or option only after a release whose image has it.
  The first release must be 1.0.0 or later: the plugin runs the `:1` tag, and a 0.x
  release publishes no major tag.
- **The command line is a table.** `packages/pplot-cli/src/commands.ts` describes every
  command (`COMMANDS`: arguments, options, output, side effects, notes, examples marked
  correct or wrong). `--help`, `--llm-help` and `--llm-help=json` are made from it, and
  `checkArgs` checks every command line against it before `cli.ts` runs the command. Add a
  command or an option there; the tests check every example against `checkArgs` and that
  the field reference of `--llm-help` covers the source schema.
- **The formats have JSON Schemas, built from code.** `packages/pplot-cli/src/schema.ts`
  builds the schema of the source files and the one of the compiled map from the code's
  tables (`TONES`, `MARKS`, `SHAPES`, `SURFACES` in `core/kinds.ts`, `STATUS_LABELS`,
  `BLOCK_KINDS`, `CONFIG_RULES`). The compiler warns about any field missing from the
  source schema (`unknown-field`, through `sourceFieldNames`). So a new field must be added
  to `schema.ts` as well, and `just schemas` run: a test compares `schemas/*.json` with the
  code, and the sample maps must compile without warnings. The tests check the schemas with
  a small validator (`test/json-schema.ts`) that knows only `SCHEMA_KEYWORDS`.

## Where things live

- `packages/pplot/src/core/`: pure logic. No DOM. Type-checked with a config that has no
  DOM library (`tsconfig.core.json`), so a DOM use there fails `just typecheck`.
- `packages/pplot/src/viewer/`: `element.ts` (the custom element: data, camera, flights,
  selection, panel, frame loop), `render.ts` (cards), `render-links.ts` (arrows),
  `input.ts` and `gestures.ts` (wheel, pointer, pinch), `surface.ts` (canvas sizing),
  `theme.ts`.
- `packages/pplot-cli/src/`: `compile.ts` (pure compiler over a file-reading function),
  `cli.ts` (the command), `html.ts` (single-file page).
- `packages/pplot/test/`: `setup-dom.ts` preloads a simulated DOM, a recording fake canvas
  (`viewer/fake-context.ts`) and a controllable `ResizeObserver` for every test file.

## Build, run, test

Everything runs in Docker through `just`. There is no JavaScript runtime on the host; do
not install one.

- `just deps`, `just dev` (demo at http://localhost:5173), `just test [path]`, `just ci`,
  `just check` (adds coverage), `just pplot compile <root.yaml> --out=<file>`,
  `just pplot sequence <root.yaml> --tag=<tag> --out=<file.svg>`, `just schemas`,
  `just html <root.yaml> [<page.html>]` (one self-contained page, no server needed).
- `just fmt` before `just ci`: the formatter is a gate.
- `just pack` makes the tarball; `just release X.Y.Z` and `just bump patch|minor|major` tag a
  release and print the publish commands. The version comes from the git tag
  (`scripts/pack.ts`); `.github/workflows/ci.yml` runs the same `just` recipes.
- The dev server compiles `samples/<name>/pplot.yaml` on each request for
  `/samples/<name>.json`. Restart `just dev` after changing `scripts/dev-server.ts`; file
  watching through the Docker mount is unreliable on macOS.
- The demo's maps are one list, made by `scripts/demo-maps.ts`: the folders of `samples/`,
  the compiled files in `demo/samples/`, and the complete map of every recipe in
  `docs/recipes.md` (`recipe-<n>`). The dev server serves it as `/maps.json` and the page
  builds its menu from it, so the page names no map. `samples/feature-tour/` shows every
  feature once; add a new feature to it. `just site` (`scripts/build-site.ts`) writes the
  demo as plain files into `out/site`, and `.github/workflows/pages.yml` publishes them to
  GitHub Pages on a push to `main`. The page uses relative addresses only, because Pages
  serves it below `/pplot/`; `just site-serve` serves it the same way for a check.

## Principles the project follows

- Zero runtime dependencies in `packages/pplot`. Ask the owner before adding any.
- Map data is untrusted. Text reaches the screen only through `fillText` or `textContent`.
  URLs go through `safeHref`. Lookups by id use `Map` or `Object.hasOwn`, never a bare
  object index (the id `__proto__` is valid).
- Deterministic layout. Ties are broken by declared order.
- Events report what the reader did. Methods and property sets fire no `node-select` or
  `view-change`.
- The frame loop is on demand: `#schedule()` requests one frame; nothing runs while idle.
- Rules are data where they can be: the kind table, the control buttons, the demo's map list.

## Gotchas

- `packages/pplot/package.json` declares the package free of side effects. An import that
  exists only for its side effect is removed by bundlers. Built-in layout strategies are
  therefore part of the registry's initial value (`core/layout/registry.ts`).
  `test/bundle.test.ts` runs the real bundle to catch this class of bug.
- The coverage threshold applies per file.
- TypeScript's `tsc` takes `--project <path>` with a space, not `=`.
- Arrow lines are computed in `core/route.ts`: `routeOrthogonal` (right angles, the default)
  and `routeControl` (one bowed curve, used when two cards are too close for a route and for
  `link-style="curved"`). A right-angle route is clamped to a box around the view, which
  changes nothing visible and keeps canvas numbers small at any distance.
  `drawLinks` works in steps: decide the sides (`routeSides`), give every end on a side its
  own point (`spreadPorts`), route, then move clashing inner pieces apart
  (`separateLanes`), then draw.
  A plain route has a fixed shape and cannot avoid a card on its first or last piece. An
  arrow whose plain route passes behind a card (`partsInside` against the cards in its
  way, `cardsInWay`) is led around: `routeAround` in `core/route-grid.ts` searches the grid
  of card borders (A*, corners cost `arrows.bendCost`, a pixel inside a card's margin costs
  40) and may use any side. It runs in step 1 with ends in the middle of the sides, to
  choose the sides, and again in step 3 with the final end points; step 3 also checks each
  plain route once more with its final end points. At most `arrows.maxDetours` arrows per
  frame, those of the focus first. The pieces of such a route move into lanes only inside
  the gap between the cards beside them (`roomOfPiece`). An arrow is kept while an end is within `NEAR_VIEW_MARGIN`
  of the view or its line crosses the view (`groupLinks`).
  Every drawn arrow is kept as corner points (`ArrowShape.points`) for hit testing and for
  placing its pill. Most element tests use the curved style, because it is one canvas call.
- Arrows lie over the frames of open containers and under the cards. Hit testing follows the
  same order (`#thingAt` in `element.ts`): a card wins over an arrow, an arrow over a frame.
  A selected arrow is remembered as its pair of stand-ins, so it survives zooming.
  A part of an arrow behind a card that is not one of its ends would read as an arrow from
  that card. `drawLinks` records those parts (`LinkFrame.hidden`, from `partsInside` in
  `core/route.ts` and the cards of the frame, `FramePlacements.cardsInView`), and
  `drawHiddenParts` draws them dashed over the cards, after the cards pass.
- The simulated DOM drops `deltaY` on wheel events. Tests move the view with pointer drags.
- Hotkeys are a table (`HOTKEYS` in `core/keyboard.ts`), and the list that "?" shows is made
  from `KEY_HELP` beside it. They are handled on the shadow root (`#onHotkey`), so they work
  from the canvas, which takes the focus on a click, and from the tree. A key pressed in a
  text field or a menu is left to that control. Cursor keys stay with the tree (`#onKey`).
- Keyboard and screen readers: `core/keyboard.ts` maps a key to an action; `viewer/mirror.ts`
  keeps a hidden `role="tree"` with only the items of the cursor's level. Rebuilding that
  tree removes the focused item, and a real browser then fires `focusout`; `#placeCursor`
  restores the keyboard mode and the focus afterwards. The simulated DOM does not fire it.
- Tests run with real timers. Use the `no-animation` attribute for instant camera moves.
- The compiler uses `Bun.YAML`, so it needs Bun. YAML errors carry no line numbers yet.
