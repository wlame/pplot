# pplot: guide for writing maps

This guide is for a person or a coding agent that must describe a system as a pplot map.
It states every feature of the map format and of the viewer, with the rules that make a map
correct and easy to read. Follow it from top to bottom the first time. Use the checklist at
the end before you deliver a map.

## 1. What a map is

A map shows one system as nested cards on a zoomable canvas, with arrows between them.

- **Node.** One item: a service, a database, a class, a host. A node may contain nodes. A
  node with children is a container.
- **Tree.** Every node has one parent. The tree is the "is inside" relation, nothing else.
- **Link.** A directed relation between two nodes: "calls", "reads", "publishes".
- **Level of detail.** From far away the reader sees a few large containers. A container
  opens when it becomes large on screen, and its children appear. Zooming is the only way
  to move between levels; there are no separate pages.
- **Merged arrows.** A link between two deep nodes is drawn between whatever stands for
  them at the current zoom. From far away, 17 links between two services are one arrow
  with the caption "17 links". After zooming in, they separate.

This has three consequences that you must design for:

1. The tree decides what the reader sees first. Put the things that matter at the top.
2. A link should join the most specific nodes you know. Write a link from the class that
   calls to the table that is read. The viewer merges links upward by itself. Never add a
   second, coarse link "service A → service B" next to the fine ones: it would be counted twice.
3. A container with more than about 12 children is hard to read. Add a level.

## 2. Files and commands

A map is one or more YAML files. Every file starts with `pplot: 1`. The compiler joins
them into one JSON file, or one HTML page that needs no server.

```bash
just pplot compile path/to/pplot.yaml --out=out/map.json --html=out/map.html
```

```bash
just html path/to/pplot.yaml out/map.html
```

```bash
just pplot sequence path/to/pplot.yaml --tag=scenario/checkout --out=out/checkout.svg
```

```bash
just pplot check path/to/pplot.yaml
```

```bash
just pplot config
```

- `--out=<file>` writes the compiled map as JSON. The viewer loads it: `<pplot-map src="map.json">`.
- `--html=<file>` writes one self-contained page with the viewer and the map inside. It
  needs no server: open it from disk or send it. `just html <root.yaml> [<page.html>]` is
  the short form (default: `out/<folder of the root file>.html`).
- `pplot check` checks the files, the references and the rules of the map (section 7,
  "Rules"), and writes nothing. It ends with exit code 1 when the map has errors or a rule
  with `severity: error` is broken: run it in CI.
- `--config=<file>` gives a YAML file of viewer settings (section 9).
- `--no-layout` leaves the stored layout out; the viewer then computes it when loading.
- `pplot sequence` draws the sequence of one scenario as an SVG file, the same picture as
  the viewer's sequence view (section 7). `--tag=<tag>` is the scenario, `--depth=<n>` the
  level of the participants (0 is the top level; default: the overview level),
  `--theme=light|dark` the look, `--out=<file>` the file (without it, the SVG is printed).
  `--tag=a,b` draws several scenarios together; a tag covers the tags below it
  (`--tag=scenario` draws every scenario). `--config=<file>` reads viewer settings: its
  `sequence` section sets the column width and the row height. A tag without numbered
  links is an error that lists the scenarios of the map.
  Use it to check a scenario while writing it, and to put the picture into a document.
- `pplot schema source` prints the JSON Schema of the source files, `pplot schema map`
  the one of the compiled JSON; `--out=<file>` writes it to a file. The repository has both in `schemas/`, and the package
  ships them (`pplot/schemas/pplot-source.schema.json`).
- `pplot config` prints every setting with its default.
- `pplot docs index|guide|recipes|method` prints this guide and the other documents, as they
  are in the version that runs. The Docker image `ghcr.io/wlame/pplot` carries them, so an
  agent outside this repository reads the documents of exactly the image it uses.
- `pplot --llm-help` prints a self-contained guide for agents: the commands with correct
  and wrong examples, a reference of every field (made from the schema), an example map and
  the common mistakes. `--llm-help=json` gives the same facts as data. `--help` is short.
- In this repository: `just samples` compiles every map in `samples/` to JSON and HTML in
  `out/`; `just schemas` writes the schemas again after the format changed; `just dev`
  serves the demo page at http://localhost:5173, which compiles `samples/<name>/pplot.yaml`
  on each request (restart it after a change to the compiler).
- Exit code 0: success. 1: the map has errors. 2: wrong usage.

The compiler prints problems with the file name. An **error** stops the compilation. A
**warning** does not: the value concerned is ignored. Deliver a map with no warnings.

### Checking a file while you write it

Start every source file with a line that names the schema, with a path relative to the
file:

```yaml
# yaml-language-server: $schema=../schemas/pplot-source.schema.json
pplot: 1
```

Editors that use the YAML language server (for example VS Code with the YAML extension)
then complete field names, show each field's description, and mark wrong values: an
unknown field, a tone or status that does not exist, a setting out of its range. An agent
without an editor can check a file against the schema with any JSON Schema validator, or
compile it: the compiler reports the same unknown fields (`unknown-field`). The schemas
use JSON Schema draft 2020-12.

## 3. The root file

```yaml
pplot: 1 # required, in every file
title: Online shop # root file only
arrows: processes # which arrows the map starts with (section 7), root file only
include: # other files, paths relative to this file
  - file: services/orders.yaml
    under: shop # the nodes of that file become children of this node
kinds: # your own kinds (section 5)
  saga: { extends: class, mark: triangle, tone: purple }
linkKinds: # the look of arrows of a link kind (section 6)
  publishes: { line: dashed, head: open }
tags: [] # declared tags and scenarios (section 7)
perspectives: [] # prepared ways to look at the map (section 7)
config: {} # viewer settings (section 9), root file only
nodes: [] # section 4
links: [] # section 6
```

Rules for `include`:

- An entry is `{ file, under }`, or only the file's path as text when the file needs no
  mount point: `include: [scenarios.yaml]`.
- An included file has the same form as the root file, without `title` and `config`.
- `under` names a node. The ids in the included file are then local to that node: a node
  `web` in a file included under `shop/orders` gets the full id `shop/orders/web`.
- Without `under`, the nodes are added at the level of the including file.
- An included file may include further files. A file may be included only once.
- A file must lie inside the folder of the root file.
- Split by ownership: one file per service or per team. This keeps each file short.

## 4. Nodes

```yaml
nodes:
  - id: order-service # required; letters, digits, "_", "." and "-"
    kind: service # section 5; decides the mark and the colour
    label: Order service # the title on the card; defaults to the id
    subtitle: Java · Spring # one quiet line under the title
    badge: v2.4 # a short value at the right of the title
    badgeTone: amber # teal, amber, purple, blue, coral or gray
    summary: Accepts orders and runs the order sagas. # 1 or 2 sentences, shown on the card
    doc: | # longer text, shown in the detail panel
      Owns the Order aggregate. Publishes order events.
    url: https://example.com/repo/orders # opened from the detail panel; http or https
    tags: [team/orders, tech/java] # section 7
    status: ok # ok, warn, error or off: a coloured dot beside the title
    owner: { name: Orders team, url: "https://example.com/teams/orders" } # or just a name
    bar: [{ value: 14, tone: teal, label: passed }, { value: 3, tone: amber, label: flaky }]
    stats: { endpoints: 12, owner: team-orders } # footer counters
    fields: { id: uuid, total: numeric } # named parts: columns of a table, members of a class
    icon: ts # file type of the chip on a file's card; default: the extension
    lane: services # the lane of the node inside its container (section 8)
    instanceOf: shop/orders # this node is a running copy of another node (see below)
    weight: 2 # relative size; omit it (see below)
    layout: { direction: down } # section 8
    meta: { anything: you need } # kept in the data, shown nowhere
    children:
      - { id: web, kind: module }
      - { id: domain, kind: module }
```

The full id of a node is the path of ids from the top, joined by "/":
`order-service/domain`. Full ids are what links, `under` and the viewer's API use.

Rules:

- **Ids are stable names, labels are for reading.** Use the real name from the system as
  the id (`order-service`, `OrderController`, `net.example.orders.domain`). A "/" is not
  allowed inside one id, because it separates levels.
- **An id is unique among its siblings.** The same local id may appear under different parents.
- **Write a `summary` for every container and every important leaf.** It is the first text
  the reader sees after the title. State what the thing does, not what it is called.
- **Size.** Without `weight`, a container's card grows with the number of nodes inside it.
  This is almost always right. Set `weight` only to make one item deliberately larger
  (weight 4 doubles the width and height) or smaller.
- **A card shows more as it grows on screen:** title, then subtitle and counters, then the
  summary, then a preview list of its first children with their sizes. You do not control
  this; you only supply the fields.
- `badge`, `bar` and `stats` are for facts that are useful at a glance: a version, a test
  ratio, a count. Give at most three `stats`.
- `bar` is a bar of coloured parts for a proportion. **Give every part a `label`.** The bar
  on the card has no room for words; the labels are shown in the tooltip and, with values
  and shares, in the detail panel. A bar without labels is a riddle. Use the same labels
  and tones for the same meaning on every card of a map.
- `status` says how the item is doing: `ok`, `warn`, `error` or `off`. It is a coloured dot
  after the title, and a single dot on a card that is too small for text, so the state of
  a whole system can be read from far away. Use it for a state that comes from a source you
  can name (monitoring, the build, a review); say the source in `summary` or `doc`. Leave
  it out where you do not know the state: no dot means "not stated", not "ok".
- `owner` says whose the item is: a team or a person. Write a name, or `{ name, initials,
  url }`. The card shows a chip with the initials (by default the first letters of the
  first two words); the tooltip and the detail panel show the name. With a `url` (http or
  https), the name in the panel is a link, for example to the team's page in another
  system. Put the owner on the item that is owned, usually the service; do not repeat it
  on every node inside. For a question such as "show what the payments team owns", add a
  tag (`team/payments`) as well: tags can be picked in the map key, owners cannot.
- `fields` lists the named parts of an item that has no children: the columns of a table,
  the members of a class, the parameters of an endpoint. Write a mapping (`{ id: uuid }`),
  or a list of text (`["id: uuid", "name"]`), or a list of `{ name, type }`. The card shows
  as many as fit, and the detail panel shows all. Use `fields` for parts that have no links
  of their own. A part that other things link to must be a child node.
- `badgeTone` colours the badge; without it the badge is neutral (gray). Use a tone only
  when it means something, and the same tone for the same meaning on every card.
- `icon` sets the file type of the chip on a card whose kind has the `document` shape
  (`file`, or a kind that extends it); other kinds ignore it. Known types: `ts`, `tsx`,
  `js`, `jsx`, `mjs`, `py`, `go`, `rs`, `java`, `kt`, `rb`, `php`, `cs`, `c`, `h`, `cpp`,
  `swift`, `sh`, `sql`, `html`, `css`, `scss`, `vue`, `svelte`, `json`, `yaml`, `yml`, `toml`,
  `xml`, `csv`, `env`, `proto`, `graphql`, `tf`, `md`, `txt`, `pdf`, `png`, `jpg`, `svg`,
  `lock`, `dockerfile`, `makefile`, `justfile`. Without `icon`, the type comes from the
  label's extension (`app.ts`) or its full name (`Dockerfile`).
- **Search finds a node by its label and its id**, not by its summary or tags. Put the
  words a reader will type into the label (or keep them in the id): a class known as
  "OrderService" must not be labelled only "Service".
  A word `name:value` in the search text narrows the search by a property: `kind:`, `tag:`
  (a tag also stands for the tags below it), `owner:`, `status:`, `in:` (the items inside a
  node, by its id) and `lane:`. Every property must hold, and the other words are looked
  for in the names: `order kind:service`, `status:error in:shop`.
- Text is shown as plain text. Markup is not interpreted.

### Copies of a node: where things run

One thing can appear in two trees: a service in the tree of the software, and its running
copies in the tree of the machines (the deployment view of C4). Write each copy as a node of
its own and name the original with `instanceOf`, like a link end: relative to the file's
mount point, or from the top with a leading "/".

```yaml
nodes:
  - id: shop
    children:
      - { id: orders, kind: container, summary: Takes and tracks orders. }
  - id: aws
    kind: area
    children:
      - id: eu-west
        children:
          - { id: orders-1, instanceOf: shop/orders }
          - { id: orders-2, instanceOf: shop/orders, status: warn }
```

- A copy takes from its original what it does not set itself: `label`, `kind`,
  `subtitle`, `summary`, `doc`, `url` and `owner`. Its own `status`, `tags` and links are its own.
- The detail panel of a copy lists "Instance of" with its original, and the panel of the
  original lists "Runs as" with every copy, by full id. A click flies there.
- `instanceOf` is not a link: it draws no arrow. Draw the links of the running system between
  the copies, and the links of the design between the originals.
- A copy cannot name itself, a node around it or a node inside it (`bad-instance`).

### How to choose the tree

The tree answers "what is inside what". Choose one meaning for "inside" per level and keep it:

| Purpose             | Level 1          | Level 2                  | Level 3                       | Level 4         |
| ------------------- | ---------------- | ------------------------ | ----------------------------- | --------------- |
| System architecture | system or domain | service, database, queue | module or layer, table, topic | class, endpoint |
| Codebase            | repository       | package or folder        | module or file                | class, function |
| Network             | site or cloud    | network or zone          | host or cluster               | port, service   |

- Use 3 to 5 levels. Fewer gives no overview; more makes the reader zoom for too long.
- Give a container 3 to 12 children. Group further when there are more.
- Put shared infrastructure (a message broker, a database server) in its own container at
  the level of the services that use it, not inside one of them.
- Model a database as a container with its tables as children, and a broker as a container
  with its topics as children. Links then go to the exact table or topic.
- Things outside the system (a payment provider, a user's browser) are nodes of kind
  `external` at the top level or in an `area` named for them.

## 5. Kinds

A kind decides how a card looks: a small mark, a colour tone, whether the node is a card or
a tinted area, and the shape of the card. Built-in kinds:

| Purpose      | Kinds (mark, tone)                                                                                                           |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| Structure    | `group` (square, gray), `area` (square, gray, tinted area), `external` (diamond, gray), `note` (bar, gray)                   |
| Architecture | `service` (square, teal), `database` (circle, purple), `table` (bar, purple), `queue` (circle, amber), `topic` (bar, amber)  |
| Code         | `module` (square, blue), `class` (diamond, blue), `function` (triangle, blue), `folder` (square, coral), `file` (bar, coral) |
| Network      | `network` (circle, gray, tinted area), `host` (diamond, coral), `port` (circle, coral)                                       |
| States       | `state` (circle, blue, pill), `initial` (a filled dot), `final` (a ring with a dot), `choice` (a diamond)                    |
| C4           | `person` (a person, blue, pill), `system` (square, blue, tinted area)                                                        |

Some kinds have their own shape, so that they are recognised without reading:

| Shape      | Built-in kinds | What the reader sees                                                               |
| ---------- | -------------- | ---------------------------------------------------------------------------------- |
| `cylinder` | `database`     | A lid line at the top of the card, like a storage drum.                            |
| `table`    | `table`        | A header band behind the title, and the `fields` as rows.                          |
| `document` | `file`         | A folded corner, and a chip with the file type ("TS", "SQL") in place of the mark. |
| `pill`     | `topic`        | Strongly rounded corners, like a pipe that messages flow through.                  |
| `dashed`   | `external`     | A dashed border: the thing is outside the system.                                  |
| `dot`      | `initial`      | No card: a filled dot, where a state machine starts.                               |
| `ring`     | `final`        | No card: a ring with a dot inside, where a state machine ends.                     |
| `diamond`  | `choice`       | No card: a diamond with its label inside, where one event leads to several states. |
| `card`     | all others     | A plain card.                                                                      |

The file type of a `file` comes from the extension of its label (`app.ts`, `schema.sql`,
`Dockerfile`), or from its `icon` field. About 45 common types are known; an unknown type
shows the ordinary mark.

- A node without a kind is a `group` when it has children and a `note` when it has none.
  `note` is also the kind for a remark placed on the map: a card that explains, not a part
  of the system.
- An unknown kind is a warning, and the same fallback is used.
- Use `area` for a large region that only groups other things (a domain, a cloud account).
  Its background stays visible when it is open, so the reader keeps the boundary.

Declare your own kinds in the root file or any included file. A kind takes what it does not
set from the kind in `extends` (`group` when absent):

```yaml
kinds:
  aggregate: { extends: class, mark: diamond, tone: amber }
  saga: { extends: class, mark: triangle, tone: purple }
  schema: { extends: database, surface: tint }
  view: { extends: table, tone: teal } # keeps the table shape
  queue-partition: { extends: group, shape: pill } # any kind can take a shape
```

`mark` is one of `square`, `circle`, `diamond`, `triangle`, `bar`. `tone` is one of `teal`,
`amber`, `purple`, `blue`, `coral`, `gray`. `surface` is `card` or `tint`. `shape` is one of
the shapes in the table above. Make each kind
differ from the others in mark or tone, so that the map key is useful. A kind name may be
declared only once in the whole map, and a built-in kind cannot be redefined (that is a
`bad-kind` warning): extend it under a new name instead.

- **Name kinds with readable words.** The map key lists the kinds in use by their names
  (`saga`, `aggregate`, `read-model`); the detail panel and the tooltip show them too.
- **Use `surface: tint` for a kind that groups,** like `area`: an open tinted container
  keeps its coloured background, so the reader sees its boundary at every zoom. Give it a
  tone that differs from the areas around it (`schema: { extends: database, surface: tint }`).
  Use a plain card for anything that is a part of the system in its own right.

## 6. Links

```yaml
links:
  - from: order-service/web/OrderController # required
    to: order-service/domain/OrderService # required
    kind: calls # groups arrows; shown as "calls 3" on a merged arrow
    label: createOrder() # the caption of this one link
    protocol: HTTP # how the two ends talk
    description: Validates the request, then starts the saga. # shown in the detail panel
    payload: { orderId: 42, items: [{ sku: A1, qty: 2 }] } # an example, shown as JSON
    weight: 1 # importance: summed on merged arrows; heavier ones are drawn first and pull harder in the layout
    tags: [scenario/checkout] # section 7
    step: 3 # place in the order of a scenario (section 7)
    returns: order id # what comes back to the caller; a return arrow in the sequence view
    async: true # the caller does not wait: a message to a queue or topic, an event
    when: total > 1000 # the case in which the link happens: shown as "[total > 1000]"
    fromEnd: "0..*" # a short text beside the start of the arrow, such as a cardinality
    toEnd: "1" # and beside its end
    meta: { anything: you need }
```

References:

- In the root file, `from` and `to` are full ids.
- In a file that is included `under` a node, a reference is relative to that node:
  `web/OrderController`. Start it with "/" to count from the top: `/kafka/order-events`.
- A reference to a node that does not exist is an error.
- A link between a node and its own ancestor or descendant cannot be drawn; it is a warning.

Rules:

- **Always give a `kind`.** Use a small, fixed vocabulary of verbs for the whole map. The
  reader switches kinds on and off in the map key. Good sets:
  architecture: `calls`, `reads`, `writes`, `publishes`, `consumes`, `uses`;
  code: `calls`, `imports`, `extends`, `implements`, `creates`;
  network: `connects`, `routes`, `forwards`, `resolves`.
- **Direction follows the action.** The caller points at the callee. A writer points at the
  table, and so does a reader: `reads` goes from the code that reads to the table, because
  the code acts. A publisher points at the topic, and the topic points at its consumer. In
  a data flow (recipe 3) `flows` follows the data instead: from the source to the target.
- **A message that goes through a broker is two links:** producer → topic, topic → consumer.
  Do not draw producer → consumer.
- **Use `label` for the specific thing:** the endpoint, the method, the event name.
- **Use `when` for the case in which a link happens:** "writes to the archive when the
  total is over 1000". The arrow's caption reads `writes [total > 1000]`, and the map key
  lists every condition of the map: picking one keeps exactly the links that need it
  bright, with their ends. Write each condition with the same text wherever it is used
  (`total > 1000`, not once `total>1000`): different text is a different condition. Write
  the opposite case too (`otherwise`, `total ≤ 1000`), so that every branch can be picked.
  In a state machine, `when` is the guard of a transition (section 6, "State machines").
- Links also decide the layout, at every level. A link between two deep nodes counts, at
  each level above, as a link between the two ancestors that are siblings there; inside a
  container whose children are linked this way, the children are placed as a flow that
  follows the arrows (section 8). So links between classes also arrange their services.
  `weight` makes a link count more, both for the layout and for the merged arrow.
  The line of an arrow gets wider with the summed weight of its links: 0.6 pixels for every
  doubling, up to 4 pixels (`arrows.widthStep`, `arrows.maxWidth`). A link without a
  `weight` weighs 1, so a merged arrow grows with the number of its links. On a data-flow
  map, write the volume as the weight (requests per second, rows per day) in one unit for
  the whole map, and raise `arrows.maxWidth` when the volumes differ by more than 30 times.

### The look of arrows

Every arrow is a solid line with a filled head, except a single link with `async: true`,
which is dashed with an open head. The `linkKinds` table of a map gives a link kind its own
look, for every arrow of that kind:

```yaml
linkKinds:
  publishes: { line: dashed, head: open } # messages: the sender does not wait
  consumes: { line: dashed, head: open }
  reads: { line: dotted } # data that is only read
  implements: { head: none }
```

- `line` is `solid`, `dashed` or `dotted`; `head` is `filled`, `open` or `none`.
- A merged arrow takes the look of its kind when all its links have that kind; an arrow
  that merges different kinds is plain.
- Give a look to the kinds whose difference matters to the reader (calls against
  messages, writes against reads). A map where every kind has its own look is noise.
- `linkKinds` may stand in any file of the map; a kind has one look.

### State machines

A state machine is a container of states (`kind: state`) with transitions between them
(`kind: transition`). Three fields of a link make a transition complete, and its arrow
reads `event [when] / action`:

```yaml
links:
  - {
      from: Order/NEW,
      to: Order/PAID,
      kind: transition,
      event: pay,
      when: amount > 0,
      action: reserve(),
    }
  - { from: Order/PAID, to: Order/PAID, kind: transition, event: revise } # stays: a loop
```

- `event` is what triggers the transition; `when` is its guard (a condition the reader can
  pick, as above); `action` is what it does.
- A link from a state to itself is drawn as a loop at the card's corner.
- `initial`, `final` and `choice` are drawn as symbols (a dot, a ring, a diamond) instead
  of cards, and arrows end at the symbol. Give a `choice` a short question as its `label`;
  its outgoing transitions carry the answers in `when`.
- A composite state is a state with children; parallel regions are lanes inside it.

Recipe 11 is a complete example.

What the reader does with links: hovering an arrow shows its label; clicking it lists every
link behind it with protocol, description and payload; clicking a card lists its incoming
and outgoing links and highlights them.

## 7. Tags and scenarios

A tag is a label on a node or a link. Tags answer questions that the tree cannot: "which
team owns this", "which technology is this", "what takes part in a checkout".

- A tag is a path: `team/payments`, `tech/kafka`, `scenario/checkout`. The "/" makes a
  tree. Choosing `team` in the map key also chooses everything below it.
- Tags need no declaration. Declare them to give a label, a description and an order:

```yaml
tags:
  - id: team
    label: Teams
    children:
      - { id: payments, label: Payments team, description: Owns billing and refunds. }
  - id: scenario
    label: Scenarios
    children:
      - id: checkout
        label: Customer pays for an order
        description: From the web page to the bank and back.
        steps:
          - { from: shop/web, to: shop/api-gateway, kind: calls, label: POST /checkout }
          - { from: shop/api-gateway, to: shop/order-service, kind: calls, label: createOrder }
          - {
              from: shop/order-service,
              to: shop/kafka/order-events,
              kind: publishes,
              label: OrderCreated,
            }
```

Two ways of use, decided by where the tag is:

1. **A set of nodes** (tag only on nodes): the tagged nodes stay bright, everything else is
   dimmed, and the arrows between tagged nodes stay bright. Use it for owners, technology,
   deployment zones, criticality, "touched by this change".
2. **A scenario** (tag on links): exactly the tagged links stay bright, with their ends.
   Each arrow shows its step number, and the map key lists the steps in order. Use it for
   a request path, a data flow, a saga, a failure path.

**One tagged link makes a tag a scenario.** When the tags in focus are on at least one
link, only the marked links and their ends stay bright, and every other arrow is dimmed
(or left out, in the arrow mode "processes only" below); tags on nodes then only add
nodes. So never put a tag that marks a set of nodes (`team/...`, `tech/...`, `pii`) on a
link: picking it would hide every other arrow. Use two tags when you need both, for
example `pii` on the tables and `scenario/pii-export` on the links that move the data.

A scenario has a second view: **the sequence**. The button "Show as a sequence" in the list
of steps replaces the map with a sequence diagram. Each participant is a column, from the
left to the right in the order of first use. Time goes from the top to the bottom, one row
per step. The sequence opens at the overview level: each participant is shown by the
container around it (a class by its service), at the coarsest level that still has two
participants. "More participants" goes down to the exact items, and "Fewer participants"
goes back. Clicking a participant or a step returns to the map at that place. The view is
built from the same steps. Two fields of a step make it complete:

- `returns: <what comes back>` draws a dashed return arrow from the callee to the caller.
  The return is placed where the callee's work ends: after the calls that directly follow
  and that start from the callee, or from something it called and waits for. Write
  `returns: true` for a return without a caption.
- `async: true` marks a call whose caller does not wait: a message to a queue or topic, an
  event. It is drawn with an open arrow head. What its target does afterwards does not
  delay the caller's return.

When the view shows more than the overview level, the participants of one container (the
classes of one service, the topics of one broker) stand next to each other in a box with
the container's name.

A narrow bar on a lifeline (an activation bar) shows how long a participant is busy with a
call: from the call to its return, or, without a return, to the last call of its work. A
call back into a participant that is still busy gets a second bar inside the first. The
bars follow from `returns` and `async`; there is nothing else to write.

"Download SVG" in the bar of the sequence view saves the picture as a file, with the colours
of the theme in force.

Parts of a scenario can be put into a **block**: a frame in the sequence view, with its
kind and a label in the top left corner. A block is an entry of `steps` with the field
`block`, and either `steps` (one part) or `branches` (several parts):

```yaml
steps:
  - { from: web, to: api, label: POST /orders, returns: order id }
  - block: loop
    label: for each item
    steps:
      - { from: api, to: stock, label: reserve }
  - block: alternative
    branches:
      - label: payment authorized
        steps:
          - { from: api, to: kitchen, label: confirm ticket, async: true }
      - label: payment declined
        steps:
          - { from: api, to: kitchen, label: cancel ticket, async: true }
  - block: optional
    label: the customer asked for an invoice
    steps:
      - { from: api, to: mail, label: send invoice }
```

| `block`       | Meaning                                                | Usual form                 |
| ------------- | ------------------------------------------------------ | -------------------------- |
| `optional`    | The steps happen only when the label is true.          | `steps`, label: condition  |
| `loop`        | The steps repeat.                                      | `steps`, label: repetition |
| `parallel`    | The branches happen at the same time.                  | `branches`                 |
| `alternative` | Exactly one branch happens: the one whose label holds. | `branches`, label each     |

The steps inside a block are numbered on in the written order. Blocks can contain blocks.
A branch is `{ label, steps }`, or only a list of steps when it needs no label. The view
draws a dashed line where each branch begins.

Rules for scenarios:

- Write a scenario as `steps` under its tag. Each step is a full link (all fields of
  section 6). It gets the tag and the number of its place in the list.
- A step is a link of its own. If the same call already exists under `links:`, do not
  repeat it as a step: give the existing link `tags: [scenario/checkout]` and `step: 2`.
  A step counts like any link: in the merged arrows ("calls 3") and in the layout. A call
  written twice is counted twice.
- Write a scenario in one way: as `steps`, or as `links:` entries with `step` numbers. A
  mix works (the numbers are merged; equal numbers mean calls at the same time, in the
  order of the compiled list, where a file's `links:` come before its `steps`), but the
  order is then hard to read in the source.
- A step joins the most specific nodes, like any link.
- The order of the participants in the sequence is the order in which the steps first use
  them. Start the scenario at the outside (the user, the caller) so that it reads from the
  left.
- Mark every message to a queue or topic with `async: true`. Without it, the view tells the
  reader that the sender waits for everything that the message starts.
- Give `returns` only to the calls whose answer the reader needs: the response of the entry
  call, a value that decides the next step. Do not write a return as a step of its own.
- Keep a scenario to 4 to 12 steps. Split a longer one into scenarios below a common tag.
- Use a block for what the code decides: a condition (`optional`), a loop over items
  (`loop`), calls started together (`parallel`), outcomes of one step (`alternative`). Write
  the condition as the code states it (`if the card is saved`), not as a step.
- Name the tag for what happens (`scenario/checkout`), and say it in full in `label`.
- Group tags by their question at the top level: `team/…`, `tech/…`, `scenario/…`,
  `zone/…`. Never mix questions in one group.

### Processes and the arrows on the map

A system that is well built still has many links, and a map that draws all of them at once
is hard to read. The answer is not to leave links out of the map, but to draw only the
ones the reader asks about. **A process is a scenario seen from the map:** every tag that at
least one link carries is a process. The bar in the toolbar lists the processes and sets
which arrows the map draws:

- **All arrows** (the default): every arrow is drawn. A chosen process stays bright, and the
  other arrows are dimmed.
- **Processes only**: only the arrows of the chosen processes are drawn. The other links are
  left out before the arrows are routed, so they take no place on the side of a card and
  count in no merged arrow: the process looks as if it were alone on the map.
- **No arrows**: only the structure.

In the last two modes, the selected item keeps its own arrows, so the reader can always see
what one item is connected to.

A click on a process chooses it alone; a second click clears it. Shift and a click adds a
process to the chosen ones or takes it away. The keys `[` and `]` choose the previous and
the next process, and `A` changes the mode. The processes are listed in the order of the
declared tags, then the others by name; a declared `label` is the text of the button, and
a `description` is its tooltip.

```yaml
arrows: processes # the map starts with processes only; root file only
tags:
  - { id: process/checkout, label: Checkout, description: The customer pays for an order. }
  - { id: process/refund, label: Refund, description: Money goes back to the customer. }
```

Rules:

- Set `arrows: processes` on a map whose overview shows more than about 30 arrows, or where
  one container has more than about 10 links to the others. The reader then starts with
  the structure and asks for the arrows by process.
- Give every flow that a reader asks about a tag on its links, so that it is one button in
  the bar: a request path, a pipeline, a nightly job, a failure path.
- Declare the process tags with a `label` and a `description`, in the order readers need
  them. Put them under one group (`process/…` or `scenario/…`).
- A link that belongs to no process is still on the map: in "All arrows", and as an arrow
  of the selected item. Leave it without a tag when it is structure, not a step of a flow.
- Never put a tag that marks a set of nodes (`team/…`) on a link: it would become a process.

### What an item reaches, and the path between two items

A process shows the links that the author named. Two more questions need no tag, because
the viewer answers them from the links themselves:

- **What does this item reach?** The reader selects an item and presses "Show what it
  reaches" in the detail panel, or the key `I`. The item stays bright, with everything its
  links lead to and everything whose links lead to it, through any number of links. The
  rest of the map is dimmed. It answers "what does a change here touch" and "what does
  this need".
- **How does this get to that?** The reader presses "Find a path to…" (key `T`), and then
  chooses the other item: a click on the map, the Enter key on the cursor, or a result of
  the search. The shortest chain of links between the two stays bright, with numbered
  arrows. When the links only lead the other way, the path is shown that way; when there
  is none, the bar says so.

While a question is shown, a bar in the toolbar names it. For a reach, the bar has a menu
for the direction (both ways, what the item leads to, what leads to it) and one for the
distance (any, or up to 1 to 9 links), and says how many items and links the answer holds.
"Clear" or Esc ends the question. The arrows of the answer are drawn in every arrow mode,
so a map that starts with `arrows: none` still answers.

How the links are followed: an end of a link counts for the node it names and for
everything inside that node. A link to a service leads to every part of the service. A
link to one part of a service leads to that part only, not to the other parts.

A perspective asks a question with `reach`:

```yaml
perspectives:
  - id: needs-orders-table
    label: What needs the orders table
    reach: { node: shop/db/orders, direction: upstream } # both (default), upstream, downstream
  - id: near-api
    label: The API and its neighbours
    reach: { node: shop/api, depth: 1 } # at most this many links away
  - id: page-to-bank
    label: From the page to the bank
    reach: { node: shop/web, to: bank } # with `to`: the path between the two
```

Rules:

- Write the links at the level you know. A link to a container says "something in here";
  the reach then goes on from all of its parts, which is the honest answer.
- Give the direction of a link its real meaning (who calls, where data goes). The reach
  and the path follow the direction; a link written backwards gives a wrong answer.
- Use a `reach` perspective for a question that readers ask often about one item ("what
  breaks when the orders table changes"). Use a scenario when the order of the steps
  matters and the author knows it.

### Rules: what the links must not do

A map says what a system is. A rule says what it must stay. The compiler checks every
link against the rules of the map, and the viewer shows the links that break them.

```yaml
rules:
  - id: orders-own-their-tables
    description: Only the order service touches the orders tables.
    deny:
      from: { not: { id: shop/order-service } }
      to: { id: shop/db/orders }
  - id: no-direct-bank
    description: Services reach the bank through the payment service only.
    deny:
      from: { kind: service, not: { id: shop/payments } }
      to: { kind: external, tag: bank }
      link: [calls] # only links of these kinds; without it, every kind
  - id: layers
    description: A layer uses only the layers below it.
    layers: # from the top; a link to a layer written before is a break
      - { tag: layer/web }
      - { tag: layer/domain }
      - { tag: layer/storage }
    within: shop/order-service # only links with both ends inside this node
  - id: no-cycles
    description: The services do not lead to each other in a circle.
    cycles: shop # the children of this container
    severity: error # the command line fails when it is broken
```

A rule has an `id`, a `description` (one sentence that says what must hold; it is shown
with every break), and exactly one of:

- `deny: { from, to, link }`: no link goes from the nodes of `from` to the nodes of `to`.
  Without `from` or `to`, every node counts. `link` limits the rule to some link kinds.
- `layers: [...]`: the layers from the top. A link from a layer to a layer written before
  it breaks the rule. Nodes in no layer are not checked.
- `cycles: <container>`: the children of the container do not lead to each other in a
  circle, directly or through other children. These are the framed squares of the matrix
  (section 8).

`within: <node>` limits any rule to the links with both ends inside that node.

`from`, `to` and each layer are **selectors**: `{ kind, tag, id, not }`.

- `kind` is the kind written on the node. `tag` is a tag of the node; a tag also stands
  for the tags below it. `id` is a node. Each takes one value or a list, of which one must
  hold.
- A field holds for a node when the node, **or a container around it**, has the value. A
  class inside a service is "of kind service", carries the tags of the service, and lies
  inside its `id`.
- Every field that is given must hold. `not: <selector>` holds for the nodes that the
  inner selector does not hold for.
- In an included file, an `id`, `within` and `cycles` follow the mount point, like the ends
  of a link.

What happens with a broken rule:

- The compiler reports it as the warning `rule-broken`, with the link and the description
  of the rule. A cycle is one warning that names its members. The map is still written,
  so that the break can be seen.
- With `severity: error`, `pplot compile` and `pplot check` end with exit code 1. With the
  default `severity: warning`, the exit code stays 0.
- The map key of the viewer lists the rules under "Rules", each with the number of links
  that break it. Choosing a rule keeps those links bright and dims the rest, like a
  condition. A rule that holds is listed and cannot be chosen.
- The detail panel of an arrow says which rule its link breaks.
- A perspective puts rules in focus with `rules: [<id>, ...]`.

Rules:

- Write a rule only for something the team has decided: a boundary, an ownership, a layer
  order. A rule is a statement about the system, not a filter for the reader.
- Give every rule a `description` in plain words. It is the text a person reads when the
  check fails.
- Start a new rule as a warning. Make it `severity: error` when no link breaks it, so that
  the next break fails the check.
- A broken rule on a map is a finding. Fix the system, or write the exception into the
  rule with `not`. Do not leave the link out of the map: the map must stay true.
- Tags for layers (`layer/web`) go on nodes only. A tag on a link makes a process (see
  "Processes and the arrows on the map").

### Perspectives

A perspective is a prepared way to look at the map, with a name. The reader picks it from
a menu at the top of the map. Use perspectives to answer the questions of the purpose
directly: "the checkout", "only the data", "what the payments team owns".

```yaml
perspectives:
  - id: overview
    label: Overview
    description: All services and everything that connects them.
  - id: checkout
    label: Checkout, step by step
    description: What happens when a customer pays.
    tags: [scenario/checkout] # the tags in focus
    sequence: true # open the scenario as a sequence
  - id: data
    label: Data
    description: Who reads and writes which table.
    only: [reads, writes] # show only these link kinds
    focus: shop/orders-db # the view starts on this node
  - id: payments-team
    label: Payments team
    tags: [team/payments]
    hide: [uses] # switch these link kinds off
  - id: large-orders
    label: Large orders
    when: [total > 1000] # the conditions in focus
  - id: structure
    label: Structure
    arrows: none # all, processes or none; without it, the map's own mode
```

- `id` is required: letters, digits, "_", "." and "-". It is what links and the host page use.
- `tags` are put in focus, exactly as if the reader picked them in the map key.
- `only` lists the link kinds to show; all others are switched off. `hide` lists the kinds
  to switch off. Use one of the two. Write `null` in the list for links without a kind.
- `focus` is the node the view flies to. Without it, the view shows the whole map. In an
  included file, the reference follows the mount point, like a link.
- `sequence: true` opens the scenario of the `tags` as a sequence.
- `paths: <node>` opens the lanes of that container as paths (section 8, "Lanes as paths").
  The reference follows the mount point, like `focus`.
- `rules` lists rules by id to put in focus: the links that break one of them stay bright
  (section 7, "Rules").
- `matrix: <node>` opens the matrix of the links between the children of that container
  (section 8, "The links of a container as a matrix"). The reference follows the mount
  point, like `focus`.
- `reach: { node, direction, depth, to }` asks what a node reaches, or with `to` shows the
  path between two nodes (section 7, "What an item reaches"). The references follow the
  mount point, like `focus`.
- `when` lists conditions to put in focus, exactly as if the reader picked them in the map
  key. Give each important case of a flow its perspective.
- `arrows` sets which arrows are drawn: `all`, `processes` or `none`. Without it, the
  perspective uses the map's own `arrows`. A perspective of one process with
  `arrows: processes` shows that process alone on the map.
- With both `only` and `hide`, `only` is used and the compiler warns. A `focus` on a node
  that does not exist is a warning, and the view starts on the whole map.
- A perspective changes only what is shown. It cannot change the tree or the layout.
- The reader steps through the perspectives in their written order with the buttons beside
  the menu, or the keys `,` and `.`. While a perspective is in use, a caption in the
  toolbar shows its place ("3 of 7") and its `description`. Written in a good order, the
  perspectives are a guided tour of the map.
- After choosing a perspective, the reader is free: any filter change by hand ends it.

Rules:

- Write the first perspective as the plain overview, with no filters.
- Write one perspective for each question in the purpose of the map, 3 to 7 in total.
- A `label` says what the reader will see. A `description` says what question it answers.
- Give each scenario that matters a perspective, so that it is one click away.

## 8. Layout

The layout is automatic. Each container arranges its own children:

- **No links between the children:** a grid, in the order you wrote the children. Write
  them in a meaningful order.
- **Links between the children:** a flow in layers that follows the arrows. Sources come
  first. The direction (to the right or down) is chosen to fit the container. A long flow
  may wrap into bands.
- **Children with a `lane`:** named lanes. See below.

Hints, per container, only when the automatic result is not good:

```yaml
layout: { direction: right } # or down: the direction of a flow or of the lanes
layout: { columns: 4 } # the number of columns of a grid
layout: { strategy: grid } # force a grid although the children are linked
layout: { lanes: [edge, services, data] } # the order of the lanes
layout: { lanes: [Sources, Ingest, Store], flow: forward } # lanes are stages; links go forward
```

- `strategy` is `grid`, `layered` (the flow), `lanes` or `tree`; the automatic choice is
  almost always right. `tree` is never chosen by itself: write it for a hierarchy that is
  written as links (below). A host page can add strategies of its own (`registerLayout` in the
  package's API) and name them here.
- `columns` applies to a grid only. `direction` applies to a flow and to lanes.
- **The top level takes no hints:** there is no node to write them on. The top-level nodes
  are laid out like the children of any container (a grid, a flow, or lanes in the order
  of first use). To control them, put them into one `area` and give the hints to it; that
  is also the usual design (the system as one area, things outside it beside it).

### Trees

When the children of a container form a hierarchy through their links (who reports to whom,
which class extends which, which decision leads to which), `layout: { strategy: tree }`
draws it as a tree: every child below its parent, each parent centred over its children,
several roots side by side.

```yaml
nodes:
  - id: model
    layout: { strategy: tree, direction: up } # links point from the child to the parent
    children:
      - { id: Animal, kind: class }
      - { id: Dog, kind: class }
      - { id: Cat, kind: class }
links:
  - { from: model/Dog, to: model/Animal, kind: extends }
  - { from: model/Cat, to: model/Animal, kind: extends }
```

- A link from A to B makes A the parent of B. With `direction: up` the links point from the
  child to the parent (`extends`, `reports to`); the parent is still on top.
- `direction: right` grows the tree from the left to the right.
- A node keeps its first parent; other links to it are drawn as arrows but are not branches.

### Lanes

Use lanes when the place of a card must carry a meaning that you choose: the stage of a
pipeline, the tier of an architecture, the owner. Give each child of one container a
`lane`, and the container shows one named band per lane with its cards inside.

```yaml
nodes:
  - id: shop
    kind: area
    layout: { lanes: [Edge, Services, Data] }
    children:
      - { id: web, kind: service, lane: Edge }
      - { id: gateway, kind: service, lane: Edge }
      - { id: orders, kind: service, lane: Services }
      - { id: orders-db, kind: database, lane: Data }
```

- The lanes follow the order in `layout.lanes`. A lane that is not listed comes after the
  listed ones, in the order of first use. Always list the lanes: the order then does not
  depend on the order of the children.
- `direction: right` (the default) makes the lanes columns from the left to the right.
  `direction: down` makes them rows from the top to the bottom.
- Inside a lane, the cards keep the order in which you wrote them. A lane with many cards
  continues on a second line inside its band.
- The lane name is shown as written. Use a short name with a capital letter.
- Lanes ignore the links: you decide the place. Order the lanes so that most arrows go one
  way, from the first lane to the last.
- A child without a lane is placed after the lanes, without a band. Give every child of a
  container a lane, or none.
- Lanes belong to one container. Its children may have lanes of their own inside.
- Use 2 to 6 lanes. With more, the cards become small.
- **Stages of a flow:** add `flow: forward` when the lanes are the stages of a pipeline. Every
  link between two children (or nodes inside them) must then go to a later lane; a link
  within one lane or back to an earlier one is the warning `flow-backward`. Move a node to
  the right stage, or leave `flow` out when the process has real loops back.

### Lanes as paths

A container with at least two lanes has a second picture, **the paths view**: one column of
names per lane, without boxes, and curved lines from each name to what it leads to in the
later lanes. It answers "what can this lead to, and what leads here". Pointing at a name
(or giving it the keyboard focus) shows the paths through it: what it leads to and what
that leads to, what leads to it, and the lines between them. A click keeps the paths shown;
a double click, Enter or "Show on the map" goes to the item on the map. A name whose node
has a `url` gets a mark that opens that address. "Download SVG" saves the picture.

The reader opens it with "Show as paths" in the detail panel of the container, or with the
key `L` (for the selected item, else for the item in the centre of the view; the nearest
container with lanes around it is used). A perspective opens it with `paths: <container>`.

```yaml
perspectives:
  - id: triage
    label: Triage, as paths
    paths: support/triage # a container with lanes
nodes:
  - id: support
    children:
      - id: triage
        layout: { lanes: [What you see, First signal, Runbook] }
        children:
          - { id: slow, lane: What you see, label: pages are slow }
          - { id: queue, lane: First signal, label: the queue grows }
          - { id: workers, lane: Runbook, url: "https://example.com/runbooks/workers" }
links:
  - { from: support/triage/slow, to: support/triage/queue }
  - { from: support/triage/queue, to: support/triage/workers }
```

- The columns are the lanes, in their order. The names of a column are the children of
  that lane, in the written order: write them so that few lines cross.
- A line joins two children of different lanes and stands for every link between them, or
  between nodes inside them. It is read from the earlier lane to the later one, whichever
  way the link is written. Links inside one lane are not drawn.
- Use it for a diagnosis (symptom, signal, where to look), for a pipeline (source, stage,
  sink), for a mapping (requirement, component, test): three to five lanes of short names
  where the reader follows a path from one side to the other.
- Write the `label` of such an item as a short phrase, not as an identifier. Up to about
  40 characters fit in a column.
- Give the last lane a `url` when its items are pages to read: the picture then is an
  index that leads there.

The layout of one container never depends on another container. Adding a node changes only
the container it is in, and sometimes the size of the containers around it.

### The links of a container as a matrix

A container whose children are linked with each other has one more picture, **the matrix**:
the children as rows and as columns, and in each square the number of links from the
row's child to the column's child. It is the picture for a container where arrows fail:
many children, each linked with many others.

- A link counts for the children that hold its two ends, as on the map while the children
  are closed. The diagonal shows the links inside one child.
- The rows are in the order of use: a child comes before the children it leads to. In a
  container without cycles, every filled square then lies above the diagonal.
- Children that lead to each other, directly or through others, form a cycle. The squares
  between them have a frame, and the line under the picture says how many such groups
  there are. A filled square below the diagonal is always part of a cycle.
- A stronger fill means more links. When links cross the border of the container, a last
  row and a last column named "outside" count them.
- A click on a square goes to the map with that arrow selected. A click on a name goes to
  the item.

The reader opens it with "Show as a matrix" in the detail panel of the container, or with
the key `X` (for the selected item, else for the item in the centre of the view; the
nearest container with linked children around it is used). A perspective opens it with
`matrix: <container>`. "Download SVG" saves the picture. The top level of the map has no
matrix: it has no node to name.

```yaml
perspectives:
  - id: coupling
    label: Who uses whom in the shop
    matrix: shop # a container whose children are linked with each other
```

Rules:

- Use the matrix for a container with more than about 8 children, or with more links
  between its children than children. Below that, the arrows are easier to read.
- A frame in the matrix is a finding. Either the cycle is real, and worth a sentence in
  the `summary` of the container, or one of its links is written in the wrong direction.

## 9. Settings

Every tuning number of the viewer is a setting. Change settings only for a reason that
comes from the map: a map with very many arrows, very long names, or a wall display.
Places, later wins: the `config:` section of the root file; the file given with
`--config=<file>`; the `config` property of the element.

All settings with their defaults (the output of `pplot config`):

```yaml
detail:
  # A container starts to open at this share of the view. Range 0.02 to 0.6.
  openStart: 0.24
  # A container is fully open at this share of the view. Range 0.03 to 0.95.
  openEnd: 0.4
  # A container never starts to open below this width (px). Range 20 to 4000.
  minOpenPx: 220
  # A container always starts to open at this width (px). Range 20 to 8000.
  maxOpenPx: 640
layout:
  # Gap between cards in a grid, as a share of a card's height. Range 0 to 2.
  gridGap: 0.12
  # Gap between cards of one layer, as a share of a card. Range 0 to 2.
  cardGap: 0.16
  # Smallest gap between two layers, as a share of a card. Range 0 to 2.
  layerGap: 0.22
  # Added to a layer gap for every arrow through it. Range 0 to 1.
  layerGapPerArrow: 0.045
  # Largest gap between two layers, as a share of a card. Range 0 to 4.
  layerGapMax: 0.45
  # Gap between the bands of a wrapped flow, as a share of a card. Range 0 to 4.
  bandGap: 0.5
  # Gap between two lanes, as a share of a card. Range 0 to 4.
  laneGap: 0.3
  # A flow wraps only with at least this many layers. Range 2 to 1000.
  minColumnsToWrap: 5
  # The largest number of bands of a wrapped flow. Range 1 to 12.
  maxBands: 4
  # Largest width of a plain child, as a share of its parent. Range 0.05 to 1.
  maxChildWidth: 0.56
  # Weight added each time a container's content doubles. Range 0 to 4.
  weightPerDoubling: 0.5
  # The largest default weight of a container. Range 1 to 16.
  maxContentWeight: 4
arrows:
  # The largest number of arrows in one frame. Range 1 to 5000.
  maxDrawn: 600
  # Arrows drawn while nothing is in focus. Range 1 to 5000.
  maxQuiet: 40
  # Most off-screen labels shown without a focus. Range 0 to 200.
  maxEdgeLabels: 10
  # Opacity of arrows while nothing is in focus. Range 0.05 to 1.
  quietOpacity: 0.45
  # Opacity of arrows outside the focus. Range 0 to 1.
  dimmedOpacity: 0.12
  # Opacity of the part of an arrow behind a card, as a share of the arrow's own; 0 hides it. Range 0 to 1.
  hiddenOpacity: 0.8
  # The widest line of an arrow (px). Range 1 to 16.
  maxWidth: 4
  # Extra line width each time the summed weight of an arrow's links doubles (px); 0 draws all arrows alike. Range 0 to 4.
  widthStep: 0.6
  # Corner radius of right-angle arrows (px). Range 0 to 40.
  cornerRadius: 8
  # Distance between arrow ends on one side of a card (px). Range 2 to 40.
  portSpacing: 9
  # Distance between parallel arrow pieces (px). Range 2 to 40.
  laneSpacing: 6
  # Space between a card and an arrow that goes around it (px). Range 2 to 60.
  clearance: 12
  # Extra length that one corner of an arrow around cards is worth (px). Range 0 to 400.
  bendCost: 40
  # Most arrows per frame that are led around cards; 0 switches this off. Range 0 to 500.
  maxDetours: 24
  # Text size of arrow pills and edge labels (px). Range 8 to 24.
  captionSize: 11
  # Arrows shorter than this get no pill (px). Range 0 to 1000.
  minCaptionLength: 56
text:
  # Smallest title size (px). Range 6 to 40.
  titleMin: 10
  # Largest title size (px). Range 6 to 80.
  titleMax: 24
  # Smallest size of an open container's title (px). Range 6 to 40.
  headerMin: 10
  # Largest size of an open container's title (px). Range 6 to 80.
  headerMax: 14
  # Smallest size of subtitles, summaries and counters (px). Range 6 to 40.
  smallMin: 9
  # Largest size of subtitles, summaries and counters (px). Range 6 to 80.
  smallMax: 14
  # Most lines of a summary on a card. Range 0 to 12.
  summaryLines: 3
view:
  # Margin of the centre of the view, as a share of the view. Range 0 to 0.45.
  centreInset: 0.15
  # Zoom factor of one key press or button press. Range 1.05 to 4.
  zoomStep: 1.6
  # Move of one key press, as a share of the view's smaller side. Range 0.02 to 1.
  panStep: 0.2
  # Space around a container after a flight. Range 0 to 0.45.
  flyPaddingContainer: 0.06
  # Space around a childless item after a flight. Range 0 to 0.45.
  flyPaddingLeaf: 0.2
flight:
  # Shortest animated move (ms). Range 0 to 5000.
  minMs: 250
  # Longest animated move (ms). Range 0 to 10000.
  maxMs: 900
  # Added per doubling of the zoom (ms). Range 0 to 2000.
  msPerDoubling: 140
panels:
  # Most search results shown. Range 1 to 50.
  searchResults: 8
  # Most links listed in the detail panel. Range 1 to 500.
  panelLinks: 40
sequence:
  # Width of a participant's column in the sequence view (px). Range 80 to 600.
  columnWidth: 180
  # Height of a step's row in the sequence view (px). Range 24 to 200.
  rowHeight: 46
```

Common changes:

- Containers open too early or too late: `detail.openStart` and `detail.openEnd`.
- Too many or too few arrows at the overview: `arrows.maxQuiet`.
- Cards too close for the arrows between them: `layout.layerGap`, `layout.cardGap`.
- Text too small on a large display: the `text` section.

## 10. The viewer

```html
<script type="module" src="pplot/define.js"></script>
<pplot-map src="map.json" style="height: 100vh"></pplot-map>
```

What the reader can do: scroll to zoom, drag to move, double-click to fly into an item,
click to select and see details, hover for a tooltip, search by name ("/" focuses the
search box), open the map key (☰) to filter link kinds and pick tags, and use the keyboard.

A breadcrumb line at the top shows where the view is: the path from the whole map to the
item in the centre of the view. A click on a crumb flies to that container. Each "›" of
the line opens a menu of the items inside the crumb before it; an item of the menu opens
the items inside it as the next column, and a click on a name flies to that item. So any
item of the map is two clicks away: one on a "›", one on the item. The menu lists the
children in the order of the map file, so write them in a meaningful order. While the view
shows only a part of the map, a minimap at the bottom shows the whole map with a frame at
the place of the view; a press or a drag on it moves the view there.

**The outline** (the ▤ button, or `O`) shows the whole tree at once, as an indented list in
place of the map key. A container's row folds and unfolds; every row says how many links come
in and go out. The path to the place of the view is unfolded and in bold. Choosing a row
flies the map there and selects the item; for the selected row, arcs in the margin join it
to the rows it is linked with, with the number of links. A link into a folded container goes
to that container's row. The filter field keeps only the items whose name contains the text,
with the path to them. Write the children of a container in a meaningful order: the outline,
like the map, keeps it.

An arrow does not pass behind a card that is not one of its two ends. When the short way
from one card to the other is blocked by a third card, the arrow goes around it, through
the free space between the cards, and it may then leave or enter a card on any side. It
keeps a distance from the cards it passes (`arrows.clearance`), and a piece that runs
between two cards runs in the middle of the gap. A way with fewer corners is preferred to
a slightly shorter one (`arrows.bendCost`). Give the cards of a container room, and put
cards that are linked next to each other: an arrow that has a free way needs no corners.

Arrows are drawn below the cards, so that no arrow covers the text of a card. Where no free
way exists (cards that stand too close, or more blocked arrows in one frame than
`arrows.maxDetours`), the part of the arrow behind a card is drawn again over the card as a
faint dashed line. The reader then sees an arrow that passes behind the card, not one that
starts or ends there (`arrows.hiddenOpacity`; 0 switches it off).

When an arrow leads to something off screen, a label at the edge of the view names its far
end ("→ billing"); a click on the label flies there. With a focus, only the labels of the
related arrows are shown; without one, only when there are few (`arrows.maxEdgeLabels`).
Labels slide along the edge so that no control covers them.

The controls have fixed places and never cover each other: search, perspectives and the
breadcrumb line at the top left, the detail panel at the top right, the map key at the
bottom left, the buttons with the minimap or the list of keys at the bottom right. On a
narrow element the panel moves below the toolbar. The look of the controls (corner radius,
spacing, text size, shadow) comes from the same CSS variables as the colours; see
"Colours and themes" in the README.

Keys work after a click on the map or after the Tab key. "?" shows the list on the map.

| Keys             | Action                                                           |
| ---------------- | ---------------------------------------------------------------- |
| Shift + arrows   | Move the view                                                    |
| `+` `-`          | Zoom in and out                                                  |
| `0`              | Show the whole map                                               |
| Arrows           | Go to the next item; Right goes into a container, Left goes out  |
| Home, End        | Go to the first or the last item of the same level               |
| Enter, Space     | Select the item                                                  |
| `F`              | Fly into the item                                                |
| `U` or Backspace | Go up one level                                                  |
| Esc              | End a reach or a path, clear the selection, or go up one level   |
| `/`              | Search                                                           |
| `M`              | Open or close the map key                                        |
| `O`              | Open or close the outline of the whole map                       |
| `P`              | Go to the menu of perspectives                                   |
| `1` to `9`       | Switch to that perspective                                       |
| `,` `.`          | Switch to the previous or the next perspective                   |
| `S`              | Show the scenario as a sequence, or go back                      |
| `L`              | Show the lanes of a container as paths, or go back               |
| `X`              | Show the links inside a container as a matrix, or go back        |
| `I`              | Show what the item leads to and what leads to it, or go back     |
| `T`              | Find a path from the item: then choose the item at the other end |
| `A`              | Draw all arrows, only those of the chosen processes, or none     |
| `[` `]`          | Choose the previous or the next process                          |
| `?`              | Show or hide the list of keys                                    |

The digits follow the order of `perspectives:` in the map file: put the perspectives that
readers need most in the first places.

| Attribute                   | Meaning                                                                    |
| --------------------------- | -------------------------------------------------------------------------- |
| `src`                       | URL of a compiled map.                                                     |
| `no-animation`              | Camera moves are instant.                                                  |
| `controls="none"`           | Hides the zoom buttons.                                                    |
| `panel="none"`              | Hides the detail panel.                                                    |
| `tooltip="none"`            | Hides the tooltip.                                                         |
| `search="none"`             | Hides the search box.                                                      |
| `link-style="curved"`       | Draws curves, not right-angle arrows.                                      |
| `perspective="<id>"`        | The perspective the map starts with. Changing it switches the perspective. |
| `perspectives="none"`       | Hides the menu of perspectives.                                            |
| `processes="none"`          | Hides the bar of arrow modes and processes.                                |
| `theme="light"` or `"dark"` | Fixes the look. Without it, the map follows the system.                    |
| `breadcrumbs="none"`        | Hides the breadcrumb line.                                                 |
| `minimap="none"`            | Hides the minimap.                                                         |

| Property or method                  | Meaning                                                                    |
| ----------------------------------- | -------------------------------------------------------------------------- |
| `data`                              | The compiled map as an object. Set it to show a map.                       |
| `config`                            | Settings of the host page (section 9).                                     |
| `getConfig()`                       | All settings in force.                                                     |
| `status`                            | `empty`, `loading`, `ready` or `error`.                                    |
| `selected`                          | The id of the selected node, or null.                                      |
| `fit()`, `zoomBy(factor)`, `up()`   | Camera moves.                                                              |
| `flyTo(id)`, `select(id)`           | Go to a node; select a node.                                               |
| `find(text)`                        | The ids of the nodes whose name matches.                                   |
| `getViewState()`, `setViewState(v)` | The view as plain data: position, selection, filters, tags.                |
| `getFilters()`, `setFilters(f)`     | `{ hiddenKinds, tags, conditions, rules, arrows: "processes" }`.           |
| `showSequence()`, `hideSequence()`  | Shows the scenario in focus as a sequence; goes back to the map.           |
| `showPaths(id?)`, `hidePaths()`     | Shows the lanes of a container as paths; goes back to the map.             |
| `pathsOpen`, `exportPaths()`        | True while the paths are shown; the picture as SVG text, or null.          |
| `showMatrix(id?)`, `hideMatrix()`   | Shows the links inside a container as a matrix; goes back.                 |
| `matrixOpen`, `exportMatrix()`      | True while the matrix is shown; the picture as SVG text, or null.          |
| `showReach(reach)`, `hideReach()`   | Asks what a node reaches, or for a path: `{ node, direction, depth, to }`. |
| `reach`                             | The question that is shown, or null.                                       |
| `showOutline()`, `hideOutline()`    | Opens or closes the outline; `outlineOpen` says which.                     |
| `exportSequence()`                  | The sequence of the scenario in focus as SVG text, or null.                |
| `sequenceOpen`                      | True while the sequence is shown.                                          |
| `location`                          | The id of the item in the centre of the view, or null.                     |
| `perspectives`, `perspective`       | The perspectives of the map; the id of the one in use, or null.            |
| `showPerspective(id)`               | Switches to a perspective: filters, sequence and start view.               |
| `refreshTheme()`, `getTheme()`      | Reads the CSS variables again; returns the colours in force.               |

Colours are CSS variables of the host page (`--pplot-accent`, `--pplot-background` and
others; the README lists all). They belong to the page that shows the map, not to the map
file: a map carries no colours of its own beyond the tones of its kinds.

Events report what the reader did; methods and property changes fire none. Each event
carries its data in `event.detail`:

| Event                | `detail`                                                                     |
| -------------------- | ---------------------------------------------------------------------------- |
| `node-select`        | `{ id, node }`: the selected node and its data; both null when cleared.      |
| `node-hover`         | `{ id, node }`: the node under the pointer, or nulls.                        |
| `link-select`        | `{ from, to, links }`: the two ends of the arrow and the links behind it.    |
| `view-change`        | `{ view }`: the view state, as `getViewState()` returns it.                  |
| `filter-change`      | `{ hiddenKinds, tags, conditions, arrows }`: the filters after the change.   |
| `perspective-change` | `{ perspective }`: the id of the perspective in use, or null.                |
| `data-error`         | `{ problems }`: why the map cannot be shown, each with `code` and `message`. |

The parts of the element can be styled from the page with `::part(...)`: `toolbar`,
`search`, `perspectives`, `processes`, `reach`, `breadcrumbs`, `panel`, `legend`, `outline`, `help`, `minimap`, `controls`,
`tooltip`, `sequence`, `paths`, `matrix`, `status`.

**Linking to a view.** The element never touches the page's address. A page keeps the view
in its URL by listening to `view-change`, `node-select` and `filter-change`, writing
`getViewState()` into the address, and calling `setViewState()` on load. The demo page
(`demo/index.html`) does this: `?map=<file>&at=<node>&view=<x>,<y>,<w>&sel=<node>&tags=
<tag>&rules=<rule>&seq=1&paths=<container>&matrix=<container>&reach=<node>,upstream&path=<node>,<node>&p=<perspective>&arrows=processes`. With it, documentation can link straight to a scenario
(`&tags=scenario/checkout&seq=1`) or a perspective (`&p=data`).

## 11. How to build a map from an existing system

1. **Decide the purpose and the reader.** One sentence: "A new engineer understands which
   service owns which data and how an order flows." This decides the tree and the tags.
2. **List the top level.** 3 to 12 things. Read the repository layout, the deployment files
   (compose files, Kubernetes manifests, Terraform) and the README.
3. **Fill each container to the depth the purpose needs.** For architecture: services,
   then modules or layers, then the classes that talk to the outside (controllers,
   handlers, repositories, clients). Leave out helpers and generated code.
4. **Add data and messaging as containers:** each database with its tables, each broker
   with its topics.
5. **Add links from evidence only.** A link must come from something you can point at: an
   import, an HTTP client call, a SQL statement, a subscription, a configuration entry. Put
   the evidence in `description` or `url` when it is not obvious. Never guess a link.
6. **Add tags** for the questions of the purpose (owner, technology).
7. **Add 2 to 5 scenarios** for the paths that the reader must understand first.
8. **Compile, open, and read the map as the reader would.** Check each level: is the first
   screen understandable? Does each container open to something meaningful?

For the tree, the link kinds and the evidence of each common kind of diagram, see
[recipes.md](recipes.md). For the full method (a plan to write before any file, the
sources of each kind of fact, how to split a large map into files, proposals for common
kinds of systems, how to keep a map current, and instructions to give an agent), see
[describing-systems.md](describing-systems.md).

## 12. Problems and their meaning

| Code                                                       | Meaning and fix                                                                                                                                                 |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bad-yaml`, `bad-file`                                     | The file is not YAML, or its top is not a mapping, or a section has the wrong type.                                                                             |
| `unsupported-format`                                       | The file does not start with `pplot: 1`.                                                                                                                        |
| `missing-file`, `include-outside`                          | An included file does not exist, or lies outside the root folder.                                                                                               |
| `include-cycle`, `duplicate-include`                       | A file includes itself, or is included twice.                                                                                                                   |
| `missing-mount`                                            | `under` names a node that does not exist.                                                                                                                       |
| `bad-id`, `duplicate-id`                                   | An id has a character that is not allowed, or is used twice under one parent.                                                                                   |
| `bad-node`, `bad-link`, `bad-tag`                          | A node, link or tag entry has the wrong form (for example no `id`, no `from`).                                                                                  |
| `unknown-link-end`                                         | `from` or `to` names a node that does not exist. Check the mount point.                                                                                         |
| `link-not-drawable`                                        | A link joins a node and its own ancestor. Remove it or aim it lower.                                                                                            |
| `unknown-kind`, `bad-kind`, `duplicate-kind`, `kind-cycle` | A kind is not declared, is malformed, is declared twice, or extends itself.                                                                                     |
| `bad-field`, `bad-weight`                                  | A field has the wrong type. The field is ignored.                                                                                                               |
| `unknown-field`                                            | The format has no such field, most often a misspelling. The field is ignored.                                                                                   |
| `duplicate-tag`                                            | A tag is declared twice. The first declaration is used.                                                                                                         |
| `bad-config`                                               | A setting does not exist or is out of range. It is ignored.                                                                                                     |
| `unknown-layout`, `bad-layout`                             | `layout.strategy` names a strategy that does not exist, or a strategy failed.                                                                                   |
| `bad-include`, `too-many-files`                            | An include entry has no `file`, or more than 2000 files are included.                                                                                           |
| `bad-perspective`, `duplicate-perspective`                 | A perspective has no valid `id`, a wrong field or a missing `focus`, or is doubled.                                                                             |
| `bad-link-kind`                                            | A style in `linkKinds` has an unknown `line` or `head`. The default is used.                                                                                    |
| `bad-instance`                                             | `instanceOf` names a node that does not exist, the node itself, or a node around or inside it.                                                                  |
| `bad-arrows`                                               | `arrows` is not `all`, `processes` or `none`. All arrows are drawn.                                                                                             |
| `flow-backward`                                            | A link goes back, or stays within one stage, in a container with `flow: forward`.                                                                               |
| `bad-rule`                                                 | A rule has no valid `id`, or cannot be used: not exactly one of `deny`, `layers` and `cycles`, a wrong selector, or a node that does not exist. It is left out. |
| `rule-broken`                                              | A link breaks a rule, or the children of a container lead to each other against a `cycles` rule. The message has the description of the rule.                   |
| `bad-status`                                               | `status` is not `ok`, `warn`, `error` or `off`. No dot is drawn.                                                                                                |
| `bad-data`                                                 | A recursive YAML alias: the data refers to itself and cannot become JSON.                                                                                       |
| `missing-parent`, `parent-cycle`, `id-path-mismatch`       | Compiled JSON written by hand: a `parentId` that does not exist, a loop of parents, or an id that does not start with its parent's id.                          |

## 13. Checklist before you deliver

- The map compiles with no errors and no warnings.
- Every source file starts with the schema line and shows no mistakes in the editor.
- The top level has 3 to 12 nodes, and each has a `summary`.
- No container has more than about 12 children.
- Every id is the real name of the thing in the system.
- Every part of every `bar` has a `label`, and every `status` comes from a named source.
- Every link has a `kind` from a small fixed set, and joins the most specific nodes.
- No coarse link repeats what finer links already say.
- Messages through a broker are two links, through the topic.
- Every link comes from evidence.
- Tags are grouped by question (`team/…`, `tech/…`, `scenario/…`).
- Each scenario has 4 to 12 steps in the real order, and a `label` that says what happens.
- A map with more than about 30 arrows on its overview starts with `arrows: processes`, and
  every flow a reader asks about is a process.
- The map has an overview perspective and one perspective per question of its purpose.
- You opened the result and read every level as the reader would.

## 14. A complete small example

```yaml
pplot: 1
title: Online shop
kinds:
  controller: { extends: class, mark: square, tone: blue }
perspectives:
  - { id: overview, label: Overview, description: The whole shop. }
  - id: place-order
    label: Placing an order
    description: What happens when a customer places an order.
    tags: [scenario/place-order]
    sequence: true
  - { id: orders-team, label: Orders team, tags: [team/orders], focus: shop }
tags:
  - id: team
    label: Teams
    children:
      - { id: orders, label: Orders team }
      - { id: platform, label: Platform team }
  - id: scenario
    label: Scenarios
    children:
      - id: place-order
        label: Customer places an order
        steps:
          - { from: browser, to: shop/gateway, kind: calls, protocol: HTTPS, label: POST /orders }
          - {
              from: shop/gateway,
              to: shop/orders/web/OrderController,
              kind: calls,
              label: createOrder,
            }
          - {
              from: shop/orders/web/OrderController,
              to: shop/orders-db/orders,
              kind: writes,
              label: INSERT,
            }
          - {
              from: shop/orders/web/OrderController,
              to: shop/kafka/order-events,
              kind: publishes,
              label: OrderCreated,
            }
          - { from: shop/kafka/order-events, to: shop/mailer, kind: consumes, label: OrderCreated }
nodes:
  - { id: browser, kind: external, label: Customer's browser }
  - id: shop
    kind: area
    label: Online shop
    summary: Sells products and ships orders.
    children:
      - {
          id: gateway,
          kind: service,
          label: API gateway,
          summary: Routes and authenticates requests.,
          tags: [team/platform],
        }
      - id: orders
        kind: service
        label: Order service
        summary: Accepts orders and stores them.
        tags: [team/orders]
        stats: { endpoints: 4 }
        children:
          - id: web
            kind: module
            children:
              - { id: OrderController, kind: controller }
      - {
          id: mailer,
          kind: service,
          label: Mailer,
          summary: Sends order confirmations.,
          tags: [team/platform],
        }
      - id: orders-db
        kind: database
        label: Orders database
        tags: [team/orders]
        children:
          - { id: orders, kind: table }
          - { id: order_lines, kind: table }
      - id: kafka
        kind: queue
        label: Kafka
        tags: [team/platform]
        children:
          - { id: order-events, kind: topic }
links:
  - { from: shop/orders/web/OrderController, to: shop/orders-db/order_lines, kind: writes }
```
