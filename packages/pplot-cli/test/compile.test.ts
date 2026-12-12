import { expect, test } from "bun:test";
import { validateMap } from "../../pplot/src/core/index";
import { type CompilerHost, compileMap, formatProblems } from "../src/compile";
import { buildHtmlPage, jsonForScript } from "../src/html";

/** A compiler host over files kept in memory. */
function memory(files: Record<string, string>): CompilerHost {
  return {
    read: (path) => (Object.hasOwn(files, path) ? files[path]! : null),
    parseYaml: (text) => Bun.YAML.parse(text),
  };
}

const ROOT = `
pplot: 1
title: Shop
include:
  - file: services/orders.yaml
    under: shop
kinds:
  saga: { extends: class, mark: triangle }
nodes:
  - id: shop
    kind: area
    label: Online shop
    layout: { direction: right }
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
`;
const ORDERS = `
pplot: 1
nodes:
  - id: orders
    kind: service
    summary: Creates orders.
    weight: 2
    children:
      - id: web
        kind: module
        children:
          - { id: OrderController, kind: class }
      - id: domain
        kind: module
        children:
          - { id: CreateOrderSaga, kind: saga }
links:
  - from: orders/web/OrderController
    to: orders/domain/CreateOrderSaga
  - from: orders/domain/CreateOrderSaga
    to: /shop/kafka/order-events
    kind: publishes
`;

const codes = (files: Record<string, string>, root = "pplot.yaml") =>
  compileMap(root, memory(files)).problems.map((p) => p.code);

test("a map in two files compiles to full ids, resolved links and a layout", () => {
  const result = compileMap(
    "pplot.yaml",
    memory({ "pplot.yaml": ROOT, "services/orders.yaml": ORDERS }),
  );
  expect(result.problems).toEqual([]);
  const map = result.map!;
  expect(result.files).toEqual(["pplot.yaml", "services/orders.yaml"]);
  expect(map.title).toBe("Shop");
  expect(map.nodes.map((n) => n.id)).toEqual([
    "shop",
    "shop/gateway",
    "shop/kafka",
    "shop/kafka/order-events",
    "shop/orders",
    "shop/orders/web",
    "shop/orders/web/OrderController",
    "shop/orders/domain",
    "shop/orders/domain/CreateOrderSaga",
  ]);
  expect(map.nodes[4]).toEqual({
    id: "shop/orders",
    parentId: "shop",
    kind: "service",
    summary: "Creates orders.",
    weight: 2,
  });
  expect(map.nodes[0]!.layout).toEqual({ direction: "right" });
  expect(map.links).toEqual([
    {
      from: "shop/gateway",
      to: "shop/orders/web/OrderController",
      kind: "calls",
      label: "POST /orders",
    },
    { from: "shop/orders/web/OrderController", to: "shop/orders/domain/CreateOrderSaga" },
    {
      from: "shop/orders/domain/CreateOrderSaga",
      to: "shop/kafka/order-events",
      kind: "publishes",
    },
  ]);
  expect(map.kinds).toEqual({ saga: { extends: "class", mark: "triangle" } });
  expect(Object.keys(map.layout!.rects)).toHaveLength(9);
  // The compiled map is exactly what the viewer accepts, including the stored layout.
  expect(validateMap(JSON.parse(JSON.stringify(map))).problems).toEqual([]);
});

test("the layout can be left out", () => {
  const result = compileMap(
    "pplot.yaml",
    memory({ "pplot.yaml": ROOT, "services/orders.yaml": ORDERS }),
    { layout: false },
  );
  expect(result.map!.layout).toBeUndefined();
});

test("compiling twice gives the same bytes", () => {
  const files = { "pplot.yaml": ROOT, "services/orders.yaml": ORDERS };
  const first = JSON.stringify(compileMap("pplot.yaml", memory(files)).map);
  expect(JSON.stringify(compileMap("pplot.yaml", memory(files)).map)).toBe(first);
});

test("an include without `under` mounts at the including file's own place", () => {
  const result = compileMap(
    "pplot.yaml",
    memory({
      "pplot.yaml":
        "pplot: 1\ninclude: [more.yaml]\nnodes: [{ id: a }]\nlinks: [{ from: a, to: b }]\n",
      "more.yaml": "pplot: 1\nnodes: [{ id: b }]\n",
    }),
  );
  expect(result.problems).toEqual([]);
  expect(result.map!.nodes.map((n) => n.id)).toEqual(["a", "b"]);
});

test("includes resolve relative to the including file, and nest", () => {
  const result = compileMap(
    "pplot.yaml",
    memory({
      "pplot.yaml": "pplot: 1\nnodes: [{ id: top }]\ninclude: [{ file: a/one.yaml, under: top }]\n",
      "a/one.yaml":
        "pplot: 1\nnodes: [{ id: one }]\ninclude: [{ file: ../b/two.yaml, under: one }]\nlinks: [{ from: one, to: one/two }]\n",
      "b/two.yaml": "pplot: 1\nnodes: [{ id: two }]\nlinks: [{ from: two, to: /top }]\n",
    }),
  );
  // The files were found and mounted. Both links join a node with its own ancestor, which is
  // a warning that names the file each link came from.
  expect(result.map!.nodes.map((n) => n.id)).toEqual(["top", "top/one", "top/one/two"]);
  expect(result.problems.map((p) => [p.severity, p.code, p.file])).toEqual([
    ["warning", "link-not-drawable", "a/one.yaml"],
    ["warning", "link-not-drawable", "b/two.yaml"],
  ]);
});

test.each([
  ["a missing root file", {}, ["missing-file"]],
  ["invalid YAML", { "pplot.yaml": "a: [1, 2\nb: {" }, ["bad-yaml"]],
  ["a list at the top", { "pplot.yaml": "- a\n- b\n" }, ["bad-file"]],
  ["a missing format line", { "pplot.yaml": "nodes: []\n" }, ["unsupported-format"]],
  ["a wrong format number", { "pplot.yaml": "pplot: 2\n" }, ["unsupported-format"]],
  [
    "a missing included file",
    { "pplot.yaml": "pplot: 1\ninclude: [gone.yaml]\n" },
    ["missing-file"],
  ],
  [
    "an include outside the folder",
    { "pplot.yaml": "pplot: 1\ninclude: [../secret.yaml]\n" },
    ["include-outside"],
  ],
  [
    "an absolute include",
    { "pplot.yaml": "pplot: 1\ninclude: [/etc/passwd]\n" },
    ["include-outside"],
  ],
  [
    "a file that includes itself",
    { "pplot.yaml": "pplot: 1\ninclude: [pplot.yaml]\n" },
    ["include-cycle"],
  ],
  [
    "a cycle of two files",
    {
      "pplot.yaml": "pplot: 1\ninclude: [b.yaml]\n",
      "b.yaml": "pplot: 1\ninclude: [pplot.yaml]\n",
    },
    ["include-cycle"],
  ],
  [
    "a file included twice",
    {
      "pplot.yaml": "pplot: 1\ninclude: [b.yaml, b.yaml]\n",
      "b.yaml": "pplot: 1\nnodes: [{ id: x }]\n",
    },
    ["duplicate-include"],
  ],
  [
    "a mount point that does not exist",
    {
      "pplot.yaml": "pplot: 1\ninclude: [{ file: b.yaml, under: nowhere }]\n",
      "b.yaml": "pplot: 1\n",
    },
    ["missing-mount"],
  ],
  ["an invalid id", { "pplot.yaml": "pplot: 1\nnodes: [{ id: 'a b' }]\n" }, ["bad-id"]],
  ["an id with a slash", { "pplot.yaml": "pplot: 1\nnodes: [{ id: 'a/b' }]\n" }, ["bad-id"]],
  ["a node without an id", { "pplot.yaml": "pplot: 1\nnodes: [{ label: x }]\n" }, ["bad-id"]],
  ["a node that is not a mapping", { "pplot.yaml": "pplot: 1\nnodes: [text]\n" }, ["bad-node"]],
  [
    "two siblings with one id",
    { "pplot.yaml": "pplot: 1\nnodes: [{ id: a }, { id: a }]\n" },
    ["duplicate-id"],
  ],
  [
    "children that are not a list",
    { "pplot.yaml": "pplot: 1\nnodes: [{ id: a, children: 7 }]\n" },
    ["bad-node"],
  ],
  [
    "a link without ends",
    { "pplot.yaml": "pplot: 1\nnodes: [{ id: a }]\nlinks: [{ from: a }]\n" },
    ["bad-link"],
  ],
  [
    "a link to an unknown node",
    { "pplot.yaml": "pplot: 1\nnodes: [{ id: a }]\nlinks: [{ from: a, to: b }]\n" },
    ["unknown-link-end"],
  ],
  [
    "one kind declared in two files",
    {
      "pplot.yaml": "pplot: 1\nkinds: { k: {} }\ninclude: [b.yaml]\n",
      "b.yaml": "pplot: 1\nkinds: { k: {} }\n",
    },
    ["duplicate-kind"],
  ],
])("%s is reported", (_name, files, expected) => {
  expect(codes(files as Record<string, string>)).toEqual(expected);
  expect(compileMap("pplot.yaml", memory(files as Record<string, string>)).map).toBeNull();
});

test("warnings do not stop the compilation and name their file", () => {
  const result = compileMap(
    "pplot.yaml",
    memory({
      "pplot.yaml": "pplot: 1\nnodes: [{ id: a, kind: nope, label: [1] }, { id: b, weight: -1 }]\n",
    }),
  );
  expect(result.map).not.toBeNull();
  expect(result.problems.map((p) => [p.severity, p.code, p.file])).toEqual([
    ["warning", "bad-field", "pplot.yaml"],
    ["warning", "unknown-kind", "pplot.yaml"],
    ["warning", "bad-weight", "pplot.yaml"],
  ]);
  expect(formatProblems(result.problems).split("\n")[0]).toBe(
    'warning: pplot.yaml: Field "label" of node "a" must be text. It is ignored. [bad-field]',
  );
});

test("a duplicate id across files names both files", () => {
  const result = compileMap(
    "pplot.yaml",
    memory({
      "pplot.yaml": "pplot: 1\nnodes: [{ id: a }]\ninclude: [b.yaml]\n",
      "b.yaml": "pplot: 1\nnodes: [{ id: a }]\n",
    }),
  );
  expect(result.problems).toHaveLength(1);
  expect(result.problems[0]!.file).toBe("b.yaml");
  expect(result.problems[0]!.message).toContain("pplot.yaml");
});

test("numbers and booleans in text fields become text", () => {
  const result = compileMap(
    "pplot.yaml",
    memory({ "pplot.yaml": "pplot: 1\nnodes: [{ id: a, label: 42, summary: true }]\n" }),
  );
  expect(result.map!.nodes[0]).toEqual({ id: "a", label: "42", summary: "true" });
});

test("data embedded in a page cannot close its script block", () => {
  const hostile = { label: "</script><script>alert(1)</script>", other: "a b" };
  const text = jsonForScript(hostile);
  expect(text).not.toContain("<");
  expect(text).not.toContain(" ");
  expect(JSON.parse(text)).toEqual(hostile);
});

test("the single-file page contains the title, the data and the script, all escaped", () => {
  const map = compileMap(
    "pplot.yaml",
    memory({
      "pplot.yaml":
        "pplot: 1\ntitle: 'A <b>bold</b> & map'\nnodes: [{ id: a, label: '</script>' }]\n",
    }),
  ).map!;
  const page = buildHtmlPage(map, 'console.log("</script>");');
  expect(page).toContain("<title>A &lt;b&gt;bold&lt;/b&gt; &amp; map</title>");
  // Exactly two script blocks close: the data block and the module block.
  expect(page.match(/<\/script>/g)).toHaveLength(2);
  expect(page).toContain('<pplot-map id="map">');
});

test("a kind named __proto__ is kept as an ordinary kind", () => {
  const result = compileMap(
    "pplot.yaml",
    memory({
      "pplot.yaml":
        'pplot: 1\nkinds: { "__proto__": { tone: teal } }\nnodes: [{ id: a, kind: "__proto__" }]\n',
    }),
  );
  expect(result.problems).toEqual([]);
  expect(Object.hasOwn(result.map!.kinds!, "__proto__")).toBe(true);
});

test("data that refers to itself is reported instead of crashing the output", () => {
  const result = compileMap(
    "pplot.yaml",
    memory({ "pplot.yaml": "pplot: 1\nnodes:\n  - id: a\n    meta: &loop\n      self: *loop\n" }),
  );
  expect(result.map).toBeNull();
  expect(result.problems.map((p) => p.code)).toEqual(["bad-data"]);
});

test("protocol and payload of a link are kept, with the payload as written", () => {
  const source = `pplot: 1
nodes: [{ id: a }, { id: b }]
links:
  - from: a
    to: b
    label: Create order
    protocol: HTTP
    description: Creates an order.
    payload:
      customerId: c-1
      items: [{ sku: TEA, quantity: 2 }]
  - from: b
    to: a
    payload: '{"ok": true}'
`;
  const result = compileMap("pplot.yaml", memory({ "pplot.yaml": source }));
  expect(result.problems).toEqual([]);
  expect(result.map!.links).toEqual([
    {
      from: "a",
      to: "b",
      label: "Create order",
      protocol: "HTTP",
      description: "Creates an order.",
      payload: { customerId: "c-1", items: [{ sku: "TEA", quantity: 2 }] },
    },
    { from: "b", to: "a", payload: '{"ok": true}' },
  ]);
});

test("card data is compiled: badge, subtitle, bar parts and stats", () => {
  const source = `pplot: 1
nodes:
  - id: orders
    kind: service
    subtitle: Go
    badge: 7.5
    badgeTone: teal
    bar: [3, { value: 1, tone: coral }, { value: -2 }, nope]
    stats: { endpoints: 12, owner: team-a, nested: { no: 1 } }
  - { id: odd, bar: text, stats: [1], badgeTone: pink }
`;
  const result = compileMap("pplot.yaml", memory({ "pplot.yaml": source }));
  expect(result.map!.nodes[0]).toEqual({
    id: "orders",
    kind: "service",
    subtitle: "Go",
    badge: "7.5",
    badgeTone: "teal",
    bar: [{ value: 3 }, { value: 1, tone: "coral" }],
    stats: [
      { label: "endpoints", value: 12 },
      { label: "owner", value: "team-a" },
    ],
  });
  expect(result.map!.nodes[1]).toEqual({ id: "odd" });
  expect(result.problems.map((p) => p.code)).toEqual(["bad-field", "bad-field"]);
});

test("settings of the root file and from outside are stored, and unusable ones are reported", () => {
  const root = `
pplot: 1
config:
  arrows: { maxQuiet: 80, cornerRadius: 999 }
  layout: { gridGap: 0.3 }
include: [{ file: part.yaml }]
nodes: [{ id: a }, { id: b }]
`;
  const part = "pplot: 1\nconfig: { arrows: { maxQuiet: 5 } }\nnodes: [{ id: c }]\n";
  const result = compileMap("root.yaml", memory({ "root.yaml": root, "part.yaml": part }), {
    config: { arrows: { maxQuiet: 120 }, text: { titleMax: 30 } },
  });
  expect(result.map?.config).toEqual({
    arrows: { maxQuiet: 120 },
    layout: { gridGap: 0.3 },
    text: { titleMax: 30 },
  });
  const messages = result.problems.filter((p) => p.code === "bad-config").map((p) => p.message);
  expect(messages).toHaveLength(2);
  expect(messages.some((m) => m.includes("arrows.cornerRadius") && m.includes("root.yaml"))).toBe(
    true,
  );
  expect(messages.some((m) => m.includes("part.yaml") && m.includes("Only the root file"))).toBe(
    true,
  );
});

test("the layout settings of a map are used for its stored layout", () => {
  const source = (gap: number) =>
    `pplot: 1\nconfig: { layout: { gridGap: ${gap} } }\nnodes: [{ id: box, children: [{ id: a }, { id: b }, { id: c }, { id: d }] }]\n`;
  const widthOfA = (gap: number) =>
    compileMap("root.yaml", memory({ "root.yaml": source(gap) })).map!.layout!.rects["box/a"]![2];
  expect(widthOfA(1.5)).toBeLessThan(widthOfA(0.05));
});

test("tags are declared as a tree, and the steps of a tag become numbered links", () => {
  const root = `
pplot: 1
include: [{ file: part.yaml, under: shop }]
tags:
  - id: scenario
    label: Scenarios
    children:
      - id: pay
        label: Customer pays
        description: From the page to the bank.
        steps:
          - { from: web, to: shop/api, label: POST /pay }
          - { from: shop/api, to: bank, kind: calls, tags: [money] }
  - id: scenario
nodes:
  - { id: web, tags: [" team / front ", 7] }
  - { id: bank }
  - { id: shop }
links:
  - { from: web, to: bank, tags: [scenario/pay], step: 9 }
  - { from: web, to: shop, step: -1 }
`;
  const part = `
pplot: 1
tags:
  - id: scenario
    children: [{ id: refund, steps: [{ from: api, to: /bank }] }]
nodes: [{ id: api }]
`;
  const result = compileMap("root.yaml", memory({ "root.yaml": root, "part.yaml": part }));
  const map = result.map!;
  expect(map.tags).toEqual([
    { id: "scenario", label: "Scenarios" },
    { id: "scenario/pay", label: "Customer pays", description: "From the page to the bank." },
    { id: "scenario/refund" },
  ]);
  expect(map.nodes.find((node) => node.id === "web")!.tags).toEqual(["team/front"]);
  expect(map.links).toEqual([
    { from: "web", to: "bank", tags: ["scenario/pay"], step: 9 },
    { from: "web", to: "shop" },
    { from: "web", to: "shop/api", label: "POST /pay", tags: ["scenario/pay"], step: 1 },
    { from: "shop/api", to: "bank", kind: "calls", tags: ["money", "scenario/pay"], step: 2 },
    // A step in an included file: its ends follow the mount point, its tag does not.
    { from: "shop/api", to: "bank", tags: ["scenario/refund"], step: 1 },
  ]);
  const codes = result.problems.map((p) => p.code).sort();
  expect(codes).toEqual(["bad-field", "duplicate-tag", "duplicate-tag"]);
});

test("blocks in the steps of a scenario are numbered on and stored with their step range", () => {
  const root = `
pplot: 1
nodes: [{ id: web }, { id: api }, { id: bank }, { id: mail }, { id: stock }]
tags:
  - id: pay
    steps:
      - { from: web, to: api, label: POST /pay }
      - block: loop
        label: for each item
        steps:
          - { from: api, to: stock, label: reserve }
      - block: alternative
        branches:
          - label: card accepted
            steps:
              - { from: api, to: bank, label: charge }
              - block: optional
                label: if a receipt is wanted
                steps: [{ from: api, to: mail, label: receipt }]
          - - { from: api, to: web, label: declined }
`;
  const result = compileMap("root.yaml", memory({ "root.yaml": root }));
  expect(result.problems).toEqual([]);
  const map = result.map!;
  expect(map.links!.map((link) => [link.label, link.step])).toEqual([
    ["POST /pay", 1],
    ["reserve", 2],
    ["charge", 3],
    ["receipt", 4],
    ["declined", 5],
  ]);
  // Outer blocks first. A branch written as a plain list has no label.
  expect(map.tags![0]!.blocks).toEqual([
    { kind: "loop", label: "for each item", first: 2, last: 2 },
    {
      kind: "alternative",
      first: 3,
      last: 5,
      branches: [{ first: 3, label: "card accepted" }, { first: 5 }],
    },
    { kind: "optional", label: "if a receipt is wanted", first: 4, last: 4 },
  ]);
});

test("a block with an unknown kind, without steps, or empty is reported", () => {
  const compile = (block: string) =>
    compileMap(
      "root.yaml",
      memory({
        "root.yaml": `pplot: 1
nodes: [{ id: a }, { id: b }]
tags:
  - id: s
    steps:
      - ${block}
`,
      }),
    );
  expect(compile("{ block: maybe, steps: [{ from: a, to: b }] }").problems[0]!.message).toContain(
    "parallel, optional, loop, alternative",
  );
  expect(compile("{ block: loop }").problems[0]!.message).toContain('either "steps" or "branches"');
  const empty = compile("{ block: loop, steps: [] }");
  expect(empty.problems.map((p) => p.severity)).toEqual(["warning"]);
  expect(empty.map!.tags![0]!.blocks).toBeUndefined();
});

test("fields that the format does not have are reported, so that a misspelling is found", () => {
  const root = `
pplot: 1
titel: Shop
nodes: [{ id: a, colour: red }, { id: b }]
links: [{ from: a, to: b, retuns: id }]
perspectives: [{ id: p, hidden: [calls] }]
tags:
  - id: s
    lable: Scenario
    steps:
      - { from: a, to: b, asynch: true }
      - { block: loop, steps: [{ from: b, to: a }], condition: always }
`;
  const result = compileMap("root.yaml", memory({ "root.yaml": root }));
  expect(result.map).not.toBeNull(); // only warnings: the fields are ignored
  const unknown = result.problems.filter((p) => p.code === "unknown-field").map((p) => p.message);
  expect(unknown).toEqual([
    'The file root.yaml has an unknown field "titel". It is ignored.',
    'Node "a" has an unknown field "colour". It is ignored.',
    'Link 1 in root.yaml has an unknown field "retuns". It is ignored.',
    'The perspective "p" has an unknown field "hidden". It is ignored.',
    'The tag "s" has an unknown field "lable". It is ignored.',
    'Step 1 of the tag "s" has an unknown field "asynch". It is ignored.',
    'A block in the tag "s" has an unknown field "condition". It is ignored.',
  ]);
});

test("conditions, events and actions of links, and the flow hint, are compiled", () => {
  const root = `
pplot: 1
nodes:
  - id: p
    layout: { lanes: [In, Out], flow: forward }
    children: [{ id: a, lane: In }, { id: b, lane: Out }]
links:
  - { from: p/a, to: p/b, when: "total > 1000", event: 7, action: " save() ", fromEnd: "0..*", toEnd: 1 }
  - { from: p/a, to: p/b, when: [nope] }
perspectives:
  - { id: large, when: ["total > 1000", 2] }
  - { id: broken, when: large }
`;
  const result = compileMap("root.yaml", memory({ "root.yaml": root }));
  const map = result.map!;
  expect(map.links![0]).toMatchObject({
    when: "total > 1000",
    event: "7",
    action: "save()",
    fromEnd: "0..*",
    toEnd: "1",
  });
  expect(map.links![1]!.when).toBeUndefined();
  expect(map.nodes[0]!.layout).toEqual({ lanes: ["In", "Out"], flow: "forward" });
  expect(map.perspectives![0]!.conditions).toEqual(["total > 1000", "2"]);
  expect(map.perspectives![1]!.conditions).toBeUndefined();
  const messages = result.problems.map((p) => p.message);
  expect(messages.some((m) => m.includes('Field "when" of link 2'))).toBe(true);
  expect(messages.some((m) => m.includes('Field "when" of the perspective "broken"'))).toBe(true);
});

test("a copy of a node resolves its original like a link end and takes its missing fields", () => {
  const root = `
pplot: 1
include: [{ file: deploy.yaml, under: cloud }]
nodes:
  - id: shop
    children:
      - { id: orders, label: Orders, kind: service, subtitle: Java, summary: Takes orders., owner: team-a }
  - id: cloud
`;
  const deploy = `
pplot: 1
nodes:
  - id: eu
    children:
      - { id: orders-1, instanceOf: /shop/orders, summary: The EU copy. }
      - { id: orders-2, instanceOf: eu/orders-1 }
      - { id: broken, instanceOf: [shop] }
`;
  const result = compileMap("root.yaml", memory({ "root.yaml": root, "deploy.yaml": deploy }));
  const byId = new Map(result.map!.nodes.map((node) => [node.id, node] as const));
  expect(byId.get("cloud/eu/orders-1")).toMatchObject({
    instanceOf: "shop/orders",
    label: "Orders",
    kind: "service",
    subtitle: "Java",
    summary: "The EU copy.",
    owner: { name: "team-a" },
  });
  // A relative reference counts from the mount point of its file.
  expect(byId.get("cloud/eu/orders-2")!.instanceOf).toBe("cloud/eu/orders-1");
  expect(byId.get("cloud/eu/broken")!.instanceOf).toBeUndefined();
  const messages = result.problems.map((p) => p.message);
  expect(messages.some((m) => m.includes('Field "instanceOf" of node "cloud/eu/broken"'))).toBe(
    true,
  );
});

test("a perspective can open the lanes of a container as paths; the reference follows the mount", () => {
  const root = `
pplot: 1
include: [{ file: flow.yaml, under: shop }]
nodes: [{ id: shop }]
`;
  const flow = `
pplot: 1
nodes:
  - id: pipeline
    children: [{ id: a, lane: In }, { id: b, lane: Out }]
perspectives:
  - { id: stages, paths: pipeline }
  - { id: odd, paths: [pipeline] }
  - { id: grid, matrix: pipeline }
  - { id: odd-grid, matrix: 5 }
`;
  const result = compileMap("root.yaml", memory({ "root.yaml": root, "flow.yaml": flow }));
  expect(result.map!.perspectives!.map((p) => p.paths)).toEqual([
    "shop/pipeline",
    undefined,
    undefined,
    undefined,
  ]);
  expect(result.map!.perspectives!.map((p) => p.matrix)).toEqual([
    undefined,
    undefined,
    "shop/pipeline",
    undefined,
  ]);
  expect(result.problems.map((p) => p.message)).toEqual([
    'Field "paths" of the perspective "odd" must be the id of a container with lanes. It is ignored.',
    'Field "matrix" of the perspective "odd-grid" must be the id of a container. It is ignored.',
  ]);
});

test("a perspective can ask for the reach of a node; its references follow the mount", () => {
  const root = `
pplot: 1
include: [{ file: flow.yaml, under: shop }]
nodes: [{ id: shop }]
`;
  const flow = `
pplot: 1
nodes: [{ id: web }, { id: bank }]
links: [{ from: web, to: bank }]
perspectives:
  - { id: impact, reach: { node: bank, direction: upstream, depth: 2.9 } }
  - { id: way, reach: { node: web, to: bank } }
  - { id: odd, reach: { node: web, direction: sideways, depth: none } }
  - { id: text, reach: web }
`;
  const result = compileMap("root.yaml", memory({ "root.yaml": root, "flow.yaml": flow }));
  expect(result.map!.perspectives!.map((p) => p.reach)).toEqual([
    { node: "shop/bank", direction: "upstream", depth: 2 },
    { node: "shop/web", to: "shop/bank" },
    { node: "shop/web" },
    undefined,
  ]);
  expect(result.problems.map((p) => p.message)).toEqual([
    'Field "direction" of "reach" of the perspective "odd" must be one of: both, downstream, upstream. Both ways are used.',
    'Field "depth" of "reach" of the perspective "odd" must be a whole number from 1. Any distance is used.',
    'Field "reach" of the perspective "text" must be written as { node: <id> }. It is ignored.',
  ]);
});

test("the node references of a rule follow the mount, and its breaks are counted", () => {
  const root = `
pplot: 1
include: [{ file: shop.yaml, under: shop }]
nodes: [{ id: shop }, { id: bank, kind: external }]
rules:
  - { id: no-cycles, cycles: shop, severity: error }
`;
  const shop = `
pplot: 1
nodes: [{ id: web }, { id: api }, { id: db, kind: database }]
links:
  - { from: web, to: api }
  - { from: api, to: web }
  - { from: web, to: db }
  - { from: api, to: /bank }
rules:
  - id: api-owns-db
    deny: { from: { not: { id: api } }, to: { id: [db, /bank], colour: red } }
  - id: layers
    layers: [{ id: web }, { id: api }]
    within: /shop
`;
  const result = compileMap("root.yaml", memory({ "root.yaml": root, "shop.yaml": shop }));
  // The unknown field of a selector passes through; the validation ignores it.
  expect(result.map!.rules as unknown).toEqual([
    { id: "no-cycles", cycles: "shop", severity: "error" },
    {
      id: "api-owns-db",
      deny: { from: { not: { id: "shop/api" } }, to: { id: ["shop/db", "bank"], colour: "red" } },
    },
    { id: "layers", layers: [{ id: "shop/web" }, { id: "shop/api" }], within: "shop" },
  ]);
  expect(result.problems.map((p) => `${p.code}: ${p.message}`)).toEqual([
    'unknown-field: A selector of the rule "api-owns-db" has an unknown field "colour". It is ignored.',
    'rule-broken: The children "shop/web", "shop/api" of "shop" lead to each other in a circle. This breaks the required rule "no-cycles"',
    'rule-broken: Link 2 from "shop/web" to "shop/db" breaks the rule "api-owns-db"',
    'rule-broken: Link 1 from "shop/api" to "shop/web" breaks the rule "layers"',
  ]);
  expect(result.brokenRequired).toBe(1);

  // A rule without a usable id is an error of the file: nothing is compiled.
  const bad = compileMap(
    "root.yaml",
    memory({ "root.yaml": "pplot: 1\nnodes: [{ id: a }]\nrules: [{ id: 5 }]\n" }),
  );
  expect(bad.map).toBeNull();
  expect(bad.problems.map((p) => `${p.severity} ${p.code}`)).toEqual(["error bad-rule"]);
  const notList = compileMap(
    "root.yaml",
    memory({ "root.yaml": "pplot: 1\nnodes: [{ id: a }]\nrules: { id: x }\n" }),
  );
  expect(notList.problems.map((p) => p.message)).toEqual(['"rules" in root.yaml must be a list.']);
});

test("a broken rule is a warning with its file; a required one is counted", () => {
  const root = `
pplot: 1
nodes:
  - id: shop
    children: [{ id: web }, { id: api }, { id: db, kind: database }]
links:
  - { from: shop/web, to: shop/api }
  - { from: shop/api, to: shop/web }
  - { from: shop/web, to: shop/db }
rules:
  - { id: no-cycles, cycles: shop, severity: error }
  - { id: api-owns-db, deny: { from: { not: { id: shop/api } }, to: { kind: database } } }
`;
  const result = compileMap("root.yaml", memory({ "root.yaml": root }));
  expect(result.map).not.toBeNull();
  expect(result.brokenRequired).toBe(1);
  expect(result.problems.map((p) => `${p.severity} ${p.code} ${p.file}`)).toEqual([
    "warning rule-broken root.yaml",
    "warning rule-broken root.yaml",
  ]);
});

test("the arrow mode is read from the root file and from perspectives", () => {
  const root = `
pplot: 1
include: [part.yaml]
arrows: processes
nodes: [{ id: a }, { id: b }]
links: [{ from: a, to: b, tags: [flow/x] }]
perspectives:
  - { id: quiet, arrows: none }
  - { id: odd, arrows: some }
`;
  const part = `
pplot: 1
arrows: none
`;
  const result = compileMap("root.yaml", memory({ "root.yaml": root, "part.yaml": part }));
  expect(result.map!.arrows).toBe("processes");
  expect(result.map!.perspectives!.map((p) => p.arrows)).toEqual(["none", undefined]);
  // The root file is read before the files it includes.
  expect(result.problems.map((p) => [p.code, p.message])).toEqual([
    [
      "bad-field",
      'Field "arrows" of the perspective "odd" must be one of: all, processes, none. It is ignored.',
    ],
    ["bad-arrows", 'Only the root file may set "arrows". It is ignored in part.yaml.'],
  ]);
  const wrong = compileMap(
    "root.yaml",
    memory({ "root.yaml": "pplot: 1\narrows: many\nnodes: []\n" }),
  );
  expect(wrong.map!.arrows).toBeUndefined();
  expect(wrong.problems.map((p) => p.code)).toEqual(["bad-arrows"]);
});

test("the styles of link kinds are collected from every file; the first one is used", () => {
  const root = `
pplot: 1
include: [part.yaml]
linkKinds: { publishes: { line: dashed, head: open } }
nodes: [{ id: a }]
`;
  const part = `
pplot: 1
linkKinds: { publishes: { line: dotted }, reads: { head: none } }
`;
  const result = compileMap("root.yaml", memory({ "root.yaml": root, "part.yaml": part }));
  expect(result.map!.linkKinds).toEqual({
    publishes: { line: "dashed", head: "open" },
    reads: { head: "none" },
  });
  expect(result.problems.map((p) => p.code)).toEqual(["duplicate-kind"]);
  const bad = compileMap(
    "root.yaml",
    memory({ "root.yaml": "pplot: 1\nnodes: [{ id: a }]\nlinkKinds: 5\n" }),
  );
  expect(bad.map).toBeNull();
});

test("tags that cannot be read are errors", () => {
  const compile = (tags: string) =>
    compileMap(
      "root.yaml",
      memory({ "root.yaml": `pplot: 1\nnodes: [{ id: a }]\ntags: ${tags}\n` }),
    );
  expect(compile("5").map).toBeNull();
  expect(compile("[{ label: no id }]").map).toBeNull();
  expect(compile("[{ id: x, steps: 5 }]").map).toBeNull();
  expect(compile("[{ id: x, children: 5 }]").map).toBeNull();
});

test("the fields of a node can be written as a mapping, as text or as a list of mappings", () => {
  const source = `
pplot: 1
nodes:
  - { id: a, kind: table, fields: { id: uuid, total: 12 } }
  - { id: b, fields: ["id: uuid", "name", " : x", 5] }
  - { id: c, fields: [{ name: id, type: uuid }, { type: lost }, { name: plain }], icon: sql }
  - { id: d, fields: 7 }
`;
  const result = compileMap("root.yaml", memory({ "root.yaml": source }));
  const node = (id: string) => result.map!.nodes.find((entry) => entry.id === id)!;
  expect(node("a").fields).toEqual([
    { name: "id", type: "uuid" },
    { name: "total", type: "12" },
  ]);
  expect(node("b").fields).toEqual([{ name: "id", type: "uuid" }, { name: "name" }]);
  expect(node("c").fields).toEqual([{ name: "id", type: "uuid" }, { name: "plain" }]);
  expect(node("c").icon).toBe("sql");
  expect(node("d").fields).toBeUndefined();
  expect(result.problems.map((p) => p.code)).toEqual(["bad-field"]);
});

test("a link can say what it returns and that its caller does not wait", () => {
  const source = `
pplot: 1
nodes: [{ id: a }, { id: b }]
links:
  - { from: a, to: b, returns: order id, async: false }
  - { from: a, to: b, returns: true, async: true }
  - { from: a, to: b, returns: 201 }
  - { from: a, to: b, returns: [1], async: maybe }
`;
  const result = compileMap("root.yaml", memory({ "root.yaml": source }));
  expect(result.map!.links).toEqual([
    { from: "a", to: "b", returns: "order id" },
    { from: "a", to: "b", returns: "", async: true },
    { from: "a", to: "b", returns: "201" },
    { from: "a", to: "b" },
  ]);
  expect(result.problems.map((p) => p.code)).toEqual(["bad-field", "bad-field"]);
});

test("lanes are read from the nodes and from the layout hint of their container", () => {
  const source = `
pplot: 1
nodes:
  - id: p
    layout: { direction: down, lanes: [ingest, 2, { no: lane }] }
    children:
      - { id: a, lane: ingest }
      - { id: b, lane: 2 }
      - { id: c }
`;
  const result = compileMap("root.yaml", memory({ "root.yaml": source }));
  const node = (id: string) => result.map!.nodes.find((entry) => entry.id === id)!;
  expect(node("p").layout).toEqual({ direction: "down", lanes: ["ingest", "2"] });
  expect(node("p/a").lane).toBe("ingest");
  expect(node("p/b").lane).toBe("2");
  expect(node("p/c").lane).toBeUndefined();
  expect(result.problems).toEqual([]);
  // The stored layout puts the two lanes one below the other.
  const rects = result.map!.layout!.rects;
  expect(rects["p/b"]![1]).toBeGreaterThan(rects["p/a"]![1] + rects["p/a"]![3]);
});

test("perspectives are compiled, with link kinds as hide or only and a focus that follows the mount", () => {
  const root = `
pplot: 1
include: [{ file: part.yaml, under: shop }]
perspectives:
  - id: overview
    label: Overview
    description: Everything.
  - { id: data, only: [reads, null], focus: shop/api, tags: [" team / data "] }
  - { id: overview, label: Again }
nodes: [{ id: shop }]
`;
  const part = `
pplot: 1
perspectives:
  - { id: inner, hide: [uses], focus: api, sequence: true }
  - { id: far, focus: /shop, hide: uses }
nodes: [{ id: api }]
`;
  const result = compileMap("root.yaml", memory({ "root.yaml": root, "part.yaml": part }));
  expect(result.map!.perspectives).toEqual([
    { id: "overview", label: "Overview", description: "Everything." },
    { id: "data", tags: ["team/data"], onlyKinds: ["reads", ""], focus: "shop/api" },
    { id: "inner", hiddenKinds: ["uses"], focus: "shop/api", sequence: true },
    { id: "far", focus: "shop" },
  ]);
  expect(result.problems.map((p) => p.code).sort()).toEqual(["bad-field", "duplicate-perspective"]);
});

test("perspectives that cannot be read are errors, and an unknown focus is a warning", () => {
  const compile = (perspectives: string) =>
    compileMap(
      "root.yaml",
      memory({ "root.yaml": `pplot: 1\nnodes: [{ id: a }]\nperspectives: ${perspectives}\n` }),
    );
  expect(compile("5").map).toBeNull();
  expect(compile("[{ label: no id }]").map).toBeNull();
  expect(compile("[{ id: has space }]").map).toBeNull();
  const lost = compile("[{ id: x, focus: nowhere }]");
  expect(lost.map).not.toBeNull();
  expect(lost.problems.map((p) => p.code)).toEqual(["bad-perspective"]);
});

test("status, owner and the labels of bar parts are read from a node", () => {
  const source = `
pplot: 1
nodes:
  - id: a
    status: warn
    owner: Orders team
    bar: [{ value: 14, tone: teal, label: passed }, { value: 1, label: "" }, 3]
  - { id: b, owner: { name: " Payments ", initials: PAY, url: "https://example.com/pay" } }
  - { id: c, status: 7, owner: { initials: X } }
  - { id: d, status: melting }
`;
  const result = compileMap("root.yaml", memory({ "root.yaml": source }));
  const node = (id: string) => result.map!.nodes.find((entry) => entry.id === id)!;
  expect(node("a").status).toBe("warn");
  expect(node("a").owner).toEqual({ name: "Orders team" });
  expect(node("a").bar).toEqual([
    { value: 14, tone: "teal", label: "passed" },
    { value: 1 },
    { value: 3 },
  ]);
  expect(node("b").owner).toEqual({
    name: "Payments",
    initials: "PAY",
    url: "https://example.com/pay",
  });
  expect(node("c").status).toBeUndefined();
  expect(node("c").owner).toBeUndefined();
  // An unknown state is kept as written and reported by the validation.
  expect(node("d").status).toBe("melting");
  expect(result.problems.map((p) => p.code).sort()).toEqual([
    "bad-field",
    "bad-field",
    "bad-status",
  ]);
});
