/**
 * JSON Schemas of the two pplot formats:
 *
 * - the source format: the YAML files an author writes (`sourceSchema`);
 * - the compiled format: the JSON file the viewer loads (`mapSchema`).
 *
 * Editors use a schema to complete field names and to mark mistakes while a file is
 * written; agents use it to check a map before compiling it. Both schemas are built here
 * from the tables in the code (tones, marks, shapes, statuses, block kinds, every setting
 * with its range), so they cannot drift from what the compiler and the viewer accept.
 * `just schemas` writes them to `schemas/`; a test checks that those files are up to date.
 *
 * The schemas are stricter than the viewer in one way: they reject fields that the format
 * does not have, so that a misspelt field is found. The compiler reports such fields too,
 * from the same lists (`sourceFieldNames`).
 */
import {
  BLOCK_KINDS,
  CONFIG_RULES,
  HEAD_STYLES,
  LINE_STYLES,
  type ConfigRule,
  MARKS,
  SHAPES,
  STATUS_LABELS,
  SURFACES,
  TONES,
  ARROW_MODES,
  REACH_DIRECTIONS,
} from "../../pplot/src/core/index";

/** A JSON Schema, as plain data. Only the keywords listed in `SCHEMA_KEYWORDS` are used. */
export type Schema = Record<string, unknown>;

/**
 * The JSON Schema keywords these schemas use. The tests check the schemas against this list,
 * so a new keyword is a deliberate choice (and must be one that common validators support).
 */
export const SCHEMA_KEYWORDS: ReadonlySet<string> = new Set([
  "$schema",
  "$id",
  "$ref",
  "$defs",
  "title",
  "description",
  "type",
  "properties",
  "required",
  "additionalProperties",
  "items",
  "enum",
  "const",
  "anyOf",
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "minItems",
  "maxItems",
  "minLength",
  "pattern",
  "default",
]);

const DRAFT = "https://json-schema.org/draft/2020-12/schema";
/** A local id: one segment of a node's path. */
const ID_SEGMENT = "^[A-Za-z0-9_.-]+$";
/** A full id: local ids joined by "/". */
const FULL_ID = "^[A-Za-z0-9_.-]+(/[A-Za-z0-9_.-]+)*$";

// ---- Small builders ----------------------------------------------------------------

const text = (description: string): Schema => ({ type: "string", description });
const ref = (name: string): Schema => ({ $ref: `#/$defs/${name}` });
const listOf = (items: Schema, description: string): Schema => ({
  type: "array",
  items,
  description,
});
const choice = (values: Iterable<string>, description: string): Schema => ({
  type: "string",
  enum: [...values],
  description,
});
/** An object with exactly these fields; `required` lists the ones that must be there. */
const record = (
  description: string,
  properties: Record<string, Schema>,
  required: string[] = [],
): Schema => ({
  type: "object",
  description,
  properties,
  ...(required.length > 0 ? { required } : {}),
  additionalProperties: false,
});
/** Free data that is passed on untouched. */
const freeData = (description: string): Schema => ({ type: "object", description });

// ---- Parts that both formats share -------------------------------------------------

const tone = choice(TONES, "A named colour; the theme decides the real colour.");
const tags = listOf(
  { type: "string", minLength: 1 },
  'Tags, as paths: "team/payments" lies below "team".',
);
const status = choice(
  Object.keys(STATUS_LABELS),
  "How the item is doing: a coloured dot beside the title.",
);
const weight: Schema = {
  type: "number",
  exclusiveMinimum: 0,
  description: "Relative size among siblings. 1 when absent; 4 doubles the card's width.",
};

const kind = record("A kind of node: how its cards look. Every field is optional.", {
  extends: text('The kind to take unset fields from. Default: "group".'),
  mark: choice(MARKS, "The small mark before the title."),
  tone: { ...tone, description: "The colour of the mark." },
  surface: choice(SURFACES, '"card": a white card; "tint": a pale coloured area.'),
  shape: choice(SHAPES, "The shape that makes the kind recognisable."),
});

const linkKind = record("The look of the arrows of one link kind.", {
  line: choice(LINE_STYLES, 'The line: "solid" (the default), "dashed" or "dotted".'),
  head: choice(HEAD_STYLES, 'The head: "filled" (the default), "open", or "none".'),
});

const layoutHints = record("Hints for the layout of the children of this container.", {
  strategy: text(
    'The layout: "grid", "layered", "lanes" or "tree", or a strategy a page registered.',
  ),
  direction: choice(
    ["right", "down", "up"],
    'The main direction of the flow or of the lanes. "up": for a tree whose links point to the parent.',
  ),
  columns: { type: "integer", minimum: 1, description: "A fixed number of grid columns." },
  lanes: listOf(
    { type: ["string", "number"] },
    "The order of the lanes. Lanes that are not listed follow.",
  ),
  flow: choice(
    ["forward"],
    "The lanes are the stages of a flow: every link between the children must go to a later lane.",
  ),
});

/** The `config` section: every setting of the viewer, with its default and range. */
function configSchema(): Schema {
  const sections: Record<string, Schema> = {};
  for (const [section, rules] of Object.entries(CONFIG_RULES)) {
    const settings: Record<string, Schema> = {};
    for (const [name, rule] of Object.entries(rules as Record<string, ConfigRule>)) {
      settings[name] = {
        type: rule.integer ? "integer" : "number",
        minimum: rule.min,
        maximum: rule.max,
        default: rule.default,
        description: rule.doc,
      };
    }
    sections[section] = record(`Settings of the "${section}" section.`, settings);
  }
  return record(
    "Settings of the viewer that this map changes. Anything left out keeps its default.",
    sections,
  );
}

const ownerFields = {
  name: { type: "string", minLength: 1, description: "A team or a person." },
  initials: text("The letters on the card's chip. Default: from the name."),
  url: text("A page about the owner. Only http and https addresses are used."),
};

const linkFields = {
  kind: text('The kind of relation, for example "calls", "publishes", "reads".'),
  label: text("The caption on the arrow."),
  protocol: text('How the ends talk, for example "HTTP", "gRPC" or "Kafka".'),
  description: text("Comments, shown in the detail panel."),
  payload: { description: "An example of what is sent: text, or any value." },
  weight: { ...weight, description: "Default 1. Weights are summed when arrows merge." },
  tags,
  step: {
    type: "number",
    exclusiveMinimum: 0,
    description: "The place of the link in the order of a scenario: 1 for the first call.",
  },
  async: { type: "boolean", description: "True when the caller does not wait: a message." },
  when: {
    type: ["string", "number"],
    description:
      'When the link happens: a condition ("total > 1000") or the guard of a transition. Shown in brackets; the reader can pick conditions.',
  },
  event: {
    type: ["string", "number"],
    description: 'The event that triggers a transition, for example "pay".',
  },
  action: {
    type: ["string", "number"],
    description: 'What a transition does, for example "reserve()". Shown after a "/".',
  },
  fromEnd: {
    type: ["string", "number"],
    description: 'A short text at the start of the arrow, for example a cardinality: "0..*".',
  },
  toEnd: {
    type: ["string", "number"],
    description: 'A short text at the end of the arrow, for example a cardinality: "1".',
  },
  meta: freeData("Free data, passed on untouched."),
};

const perspectiveFields = {
  id: { type: "string", pattern: ID_SEGMENT, description: "The name of the perspective." },
  label: text("The name in the menu."),
  description: text("One sentence about what the perspective shows."),
  tags: { ...tags, description: "The tags in focus." },
  focus: text("The node the view starts on."),
  sequence: { type: "boolean", description: "True to open the scenario as a sequence." },
  paths: text(
    "A container with at least two lanes: the perspective opens its lanes as paths (columns of names with lines between them).",
  ),
  arrows: choice(
    ARROW_MODES,
    "Which arrows to draw: all, processes (only those of the scenarios in focus) or none.",
  ),
  rules: listOf(
    { type: "string" },
    "The rules in focus, by id: the links that break one of them stay bright, and the rest is dimmed.",
  ),
  matrix: text(
    "A container whose children are linked with each other: the perspective opens the matrix of those links (children as rows and columns, the number of links in each square).",
  ),
  reach: record(
    "A question about the links of one node. Without `to`: the node, what it leads to and what leads to it stay bright. With `to`: the shortest path between the two nodes, with numbered arrows.",
    {
      node: text("The node of the question."),
      direction: choice(
        REACH_DIRECTIONS,
        "Which way to follow the links: both (the default), downstream (what the node leads to) or upstream (what leads to the node).",
      ),
      depth: {
        type: "integer",
        minimum: 1,
        description: "The largest number of links from the node. Without it, any number.",
      },
      to: text("A second node: the perspective then shows the path between the two nodes."),
    },
    ["node"],
  ),
};

/** A text, or a list of texts of which one must hold. */
const textOrTexts = (description: string): Schema => ({
  anyOf: [{ type: "string" }, { type: "array", items: { type: "string" } }],
  description,
});

const selector = record(
  "Which nodes a rule speaks about. Every field that is given must hold. A field holds for a node when the node, or a container around it, has the value.",
  {
    kind: textOrTexts("The kind of the node, as written on it. A list: one of these kinds."),
    tag: textOrTexts("A tag of the node. A tag also stands for the tags below it."),
    id: textOrTexts("A node: the selector holds for that node and for everything inside it."),
    not: ref("selector"),
  },
);

const rule: Schema = {
  ...record(
    "Something the links of the map must not do. A rule has exactly one of deny, layers and cycles. The links that break it are reported and shown in the map key.",
    {
      id: { type: "string", pattern: ID_SEGMENT, description: "The name of the rule." },
      description: text("One sentence that says what must hold. It is shown with every break."),
      severity: choice(
        ["warning", "error"],
        "warning (the default): a break is reported. error: the command line also ends with exit code 1.",
      ),
      deny: record(
        "No link may go from the nodes of `from` to the nodes of `to`. Without `from` or `to`: any node.",
        {
          from: ref("selector"),
          to: ref("selector"),
          link: textOrTexts("Only links of these kinds are forbidden."),
        },
      ),
      layers: listOf(
        ref("selector"),
        "The layers from the top. No link may go from a layer to a layer written before it. Nodes in no layer are not checked.",
      ),
      cycles: text(
        "A container: its children must not lead to each other in a circle, directly or through other children.",
      ),
      within: text("Only the links with both ends inside this node are checked."),
    },
    ["id"],
  ),
  anyOf: [{ required: ["deny"] }, { required: ["layers"] }, { required: ["cycles"] }],
};

// ---- The source format -------------------------------------------------------------

/**
 * The schema of a source file: the root file and every file it includes. They have the same
 * shape; only the root file's `title` and `config` are used.
 */
export function sourceSchema(): Schema {
  const node = record(
    "An item of the map. A node with children is a container.",
    {
      id: {
        type: "string",
        pattern: ID_SEGMENT,
        description: 'The local id: letters, digits, "_", "." and "-". The full id is the path.',
      },
      kind: text("The name of a kind: built-in (service, database, class...) or from `kinds`."),
      label: { type: ["string", "number", "boolean"], description: "The title. Default: the id." },
      subtitle: {
        type: ["string", "number", "boolean"],
        description: "A second line under the title.",
      },
      badge: {
        type: ["string", "number", "boolean"],
        description: "A short value at the right of the title.",
      },
      badgeTone: { ...tone, description: "The colour of the badge." },
      summary: {
        type: ["string", "number", "boolean"],
        description: "Short text shown on the card when there is room.",
      },
      doc: {
        type: ["string", "number", "boolean"],
        description: "Longer text for the detail panel.",
      },
      url: { type: ["string", "number", "boolean"], description: "A web page about the item." },
      icon: {
        type: ["string", "number", "boolean"],
        description: 'The file type for the chip on a file\'s card, for example "ts".',
      },
      lane: {
        type: ["string", "number", "boolean"],
        description: "The lane of the node inside its container.",
      },
      weight,
      tags,
      status,
      owner: {
        anyOf: [
          { type: "string", minLength: 1 },
          record("An owner with initials or a link.", ownerFields, ["name"]),
        ],
        description: "Who the item belongs to: a name, or { name, initials, url }.",
      },
      bar: listOf(
        {
          anyOf: [
            { type: "number", exclusiveMinimum: 0 },
            record(
              "A part of the bar.",
              {
                value: { type: "number", exclusiveMinimum: 0 },
                tone,
                label: text("What the part stands for."),
              },
              ["value"],
            ),
          ],
        },
        "A bar of coloured parts, for proportions. A part is a number or { value, tone, label }.",
      ),
      stats: {
        type: "object",
        additionalProperties: { type: ["string", "number"] },
        description: "Counters in the card's footer: { endpoints: 12 }.",
      },
      fields: {
        anyOf: [
          { type: "object", additionalProperties: { type: ["string", "number", "boolean"] } },
          listOf(
            {
              anyOf: [
                { type: "string" },
                record("A field with a type.", {
                  name: { type: ["string", "number"] },
                  type: { type: ["string", "number", "boolean"] },
                }),
              ],
            },
            'Fields as text ("id: uuid") or as { name, type }.',
          ),
        ],
        description:
          "Named parts shown on the card: the columns of a table, the members of a class.",
      },
      meta: freeData("Free data, passed on untouched."),
      layout: layoutHints,
      instanceOf: text(
        'The node this one is a running copy of (a C4 container on a server): an id relative to the file\'s mount point, or "/" + a full id. Label, kind, subtitle, summary, doc, url and owner are taken from it when not set.',
      ),
      children: listOf(ref("node"), "The nodes inside this one."),
    },
    ["id"],
  );

  const link = record(
    "A directed relation between two nodes.",
    {
      from: text('The start: a node id relative to the file\'s mount point, or "/" + a full id.'),
      to: text('The end: a node id relative to the file\'s mount point, or "/" + a full id.'),
      ...linkFields,
      returns: {
        type: ["string", "number", "boolean"],
        description: "What comes back to the caller; true for a return without a caption.",
      },
    },
    ["from", "to"],
  );

  const block = {
    ...record(
      "A part of a scenario that the sequence view frames: a loop, an option, branches.",
      {
        block: choice(BLOCK_KINDS, "What the block means."),
        label: text('The condition or the repetition, for example "for each item".'),
        steps: listOf(ref("step"), "The steps of a block with one part."),
        branches: listOf(
          {
            anyOf: [
              listOf(ref("step"), "A branch without a label."),
              record(
                "A branch with a label.",
                {
                  label: text("When this branch happens."),
                  steps: listOf(ref("step"), "The steps of the branch."),
                },
                ["steps"],
              ),
            ],
          },
          "The parts of a block with several branches.",
        ),
      },
      ["block"],
    ),
    anyOf: [{ required: ["steps"] }, { required: ["branches"] }],
  };

  const tag = record(
    "A declared tag. Declaring is optional: it gives a label, a description and an order.",
    {
      id: {
        type: "string",
        minLength: 1,
        description: 'The local name; below a parent tag it is joined with "/".',
      },
      label: text("The name in the map key."),
      description: text("One sentence about the tag."),
      steps: listOf(
        ref("step"),
        "The calls of a scenario, in order. Each gets this tag and its step number.",
      ),
      children: listOf(ref("tag"), "Tags below this one."),
    },
    ["id"],
  );

  const perspective = record(
    "A prepared way to look at the map, chosen from a menu.",
    {
      ...perspectiveFields,
      hide: listOf(
        { type: ["string", "null"] },
        "Link kinds to switch off; null stands for links without a kind.",
      ),
      only: listOf({ type: ["string", "null"] }, "The only link kinds to show."),
      when: listOf(
        { type: ["string", "number"] },
        "The conditions in focus: the links with them stay bright.",
      ),
    },
    ["id"],
  );

  const include = {
    anyOf: [
      text("A file to include, relative to this file."),
      record(
        "A file to include under a node.",
        {
          file: text("The file, relative to this file."),
          under: text("The node its nodes go under."),
        },
        ["file"],
      ),
    ],
  };

  return {
    $schema: DRAFT,
    title: "pplot map source file",
    ...record(
      "A YAML file of a pplot map: the root file or a file it includes. Compile it with `pplot compile`.",
      {
        pplot: { const: 1, description: "The version of the format. Every file starts with it." },
        title: text("The title of the map. Used in the root file only."),
        arrows: choice(
          ARROW_MODES,
          "Which arrows the map starts with: all (the default), processes (only those of the chosen scenarios) or none. The reader can change it. Used in the root file only.",
        ),
        kinds: {
          type: "object",
          additionalProperties: ref("kind"),
          description: "Kinds of nodes of this map, by name.",
        },
        linkKinds: {
          type: "object",
          additionalProperties: ref("linkKind"),
          description:
            "The look of the arrows of link kinds, by kind: { publishes: { line: dashed, head: open } }.",
        },
        nodes: listOf(ref("node"), "The top-level nodes of this file (below its mount point)."),
        links: listOf(ref("link"), "Links between nodes."),
        include: listOf(include, "Other files of the map."),
        tags: listOf(ref("tag"), "Declared tags and scenarios."),
        perspectives: listOf(ref("perspective"), "Perspectives, in the order of the menu."),
        rules: listOf(
          ref("rule"),
          "What the links must not do. Node references follow the mount point.",
        ),
        config: configSchema(),
      },
      ["pplot"],
    ),
    $defs: {
      node,
      link,
      step: { anyOf: [ref("link"), ref("block")] },
      block,
      tag,
      perspective,
      rule,
      selector,
      kind,
      linkKind,
    },
  };
}

// ---- The compiled format -----------------------------------------------------------

/** The schema of a compiled map: the JSON file that the viewer loads. */
export function mapSchema(): Schema {
  const fullId = (description: string): Schema => ({
    type: "string",
    pattern: FULL_ID,
    description,
  });
  const node = record(
    "An item of the map. Nodes form a tree through `parentId`.",
    {
      id: fullId('The full id: the local ids from the top, joined by "/".'),
      parentId: fullId("The full id of the parent. Absent for a top-level node."),
      kind: text("The name of a kind: built-in or from `kinds`."),
      label: text("The title. Default: the last part of the id."),
      subtitle: text("A second line under the title."),
      badge: text("A short value at the right of the title."),
      badgeTone: { ...tone, description: "The colour of the badge." },
      summary: text("Short text shown on the card when there is room."),
      doc: text("Longer text for the detail panel."),
      url: text("A web page about the item."),
      icon: text("The file type for the chip on a file's card."),
      lane: text("The lane of the node inside its container."),
      weight,
      tags,
      status,
      owner: record("Who the item belongs to.", ownerFields, ["name"]),
      bar: listOf(
        record(
          "A part of the bar.",
          {
            value: { type: "number", exclusiveMinimum: 0 },
            tone,
            label: text("What the part stands for."),
          },
          ["value"],
        ),
        "A bar of coloured parts, for proportions.",
      ),
      stats: listOf(
        record(
          "A footer counter.",
          { label: { type: "string" }, value: { type: ["string", "number"] } },
          ["label", "value"],
        ),
        "Counters in the card's footer.",
      ),
      fields: listOf(
        record("A named part.", { name: { type: "string" }, type: { type: "string" } }, ["name"]),
        "Named parts shown on the card.",
      ),
      meta: freeData("Free data, passed on untouched."),
      layout: layoutHints,
      instanceOf: fullId("The full id of the node this one is a running copy of."),
    },
    ["id"],
  );
  const link = record(
    "A directed relation between two nodes.",
    {
      from: fullId("The full id of the start."),
      to: fullId("The full id of the end."),
      ...linkFields,
      returns: text("What comes back to the caller. Empty: a return without a caption."),
    },
    ["from", "to"],
  );
  const stepNumber: Schema = { type: "integer", minimum: 1 };
  const tag = record(
    "A declared tag.",
    {
      id: {
        type: "string",
        minLength: 1,
        description: 'The full path of the tag, for example "scenario/checkout".',
      },
      label: text("The name in the map key."),
      description: text("One sentence about the tag."),
      blocks: listOf(
        record(
          "A part of the tag's scenario, given by the step numbers it covers.",
          {
            kind: choice(BLOCK_KINDS, "What the block means."),
            label: text("The condition or the repetition."),
            first: stepNumber,
            last: stepNumber,
            branches: listOf(
              record(
                "Where a branch begins.",
                { first: stepNumber, label: text("When this branch happens.") },
                ["first"],
              ),
              "The branches, the first included.",
            ),
          },
          ["kind", "first", "last"],
        ),
        "Frames of the sequence view. Outer blocks come first.",
      ),
    },
    ["id"],
  );
  const perspective = record(
    "A prepared way to look at the map.",
    {
      ...perspectiveFields,
      hiddenKinds: listOf(
        { type: "string" },
        'Link kinds to switch off. "" stands for links without a kind.',
      ),
      onlyKinds: listOf({ type: "string" }, "The only link kinds to show."),
      conditions: listOf(
        { type: "string" },
        "The conditions in focus (see the link field `when`).",
      ),
    },
    ["id"],
  );
  return {
    $schema: DRAFT,
    title: "pplot compiled map",
    ...record(
      "The JSON file that the <pplot-map> element loads. Made by `pplot compile`.",
      {
        $schema: text("The address of this schema, for editors."),
        version: { const: 1, description: "The version of the format." },
        title: text("The title of the map."),
        arrows: choice(
          ARROW_MODES,
          "Which arrows the map starts with: all (the default), processes (only those of the chosen scenarios) or none. The reader can change it.",
        ),
        nodes: listOf(ref("node"), "Every node, parents before their children."),
        links: listOf(ref("link"), "Links between nodes."),
        kinds: {
          type: "object",
          additionalProperties: ref("kind"),
          description: "Kinds of nodes of this map, by name.",
        },
        linkKinds: {
          type: "object",
          additionalProperties: ref("linkKind"),
          description:
            "The look of the arrows of link kinds, by kind: { publishes: { line: dashed, head: open } }.",
        },
        layout: record(
          "A stored layout. The viewer computes one when it is absent.",
          {
            rootRatio: {
              type: "number",
              exclusiveMinimum: 0,
              description: "Width divided by height of the whole map.",
            },
            rects: {
              type: "object",
              additionalProperties: {
                type: "array",
                items: { type: "number" },
                minItems: 4,
                maxItems: 4,
                description: "x, y, width, height as shares (0 to 1) of the parent's rectangle.",
              },
              description: "The rectangle of every node, by full id.",
            },
          },
          ["rootRatio", "rects"],
        ),
        tags: listOf(ref("tag"), "Declared tags, in display order."),
        perspectives: listOf(ref("perspective"), "Perspectives, in the order of the menu."),
        rules: listOf(ref("rule"), "What the links must not do."),
        config: configSchema(),
      },
      ["version", "nodes"],
    ),
    $defs: { node, link, tag, perspective, rule, selector, kind, linkKind },
  };
}

/** The fields a source file may have at each place. The compiler warns about any other. */
export function sourceFieldNames(): Readonly<
  Record<
    "file" | "node" | "link" | "block" | "tag" | "perspective" | "rule" | "selector",
    ReadonlySet<string>
  >
> {
  const schema = sourceSchema();
  const defs = schema.$defs as Record<string, Schema>;
  const names = (part: Schema) => new Set(Object.keys(part.properties as Schema));
  return {
    file: names(schema),
    node: names(defs.node!),
    link: names(defs.link!),
    block: names(defs.block!),
    tag: names(defs.tag!),
    perspective: names(defs.perspective!),
    rule: names(defs.rule!),
    selector: names(defs.selector!),
  };
}
