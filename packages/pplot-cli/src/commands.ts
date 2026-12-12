/**
 * The commands of `pplot`, described once, as data.
 *
 * Every text about the command line is made from this table, so they cannot disagree:
 *
 * - `usageText()`: the short help of `--help`;
 * - `llmHelp()`: a complete document for coding agents (`--llm-help`), with the concepts of
 *   the format, every command with correct and incorrect examples, a reference of every
 *   field (made from the source schema), a complete example map and the common mistakes;
 * - `llmHelpJson()`: the same facts as data (`--llm-help=json`).
 *
 * `checkArgs` is the one check of a command line. The program runs it before any command,
 * and the tests run it on every example of the table.
 */
import { BUILT_IN_KINDS } from "../../pplot/src/core/index";
import { DOCUMENTS as BUILT_IN_DOCUMENTS } from "./documents";
import { type Schema, sourceSchema } from "./schema";

/** One option of a command. Long options are always written with "=": `--out=map.json`. */
export interface OptionSpec {
  name: string;
  /** The placeholder of the value, for example "<file>". Absent for a switch. */
  value?: string;
  description: string;
  /** What is used when the option is left out. */
  default?: string;
  /** True when the command cannot run without it. */
  required?: boolean;
}

/** One example command line, with the reason it is right or wrong. */
export interface ExampleSpec {
  /** The words after `pplot`. */
  args: string[];
  correct: boolean;
  note: string;
}

/** One command of the program. */
export interface CommandSpec {
  name: string;
  summary: string;
  /** The words after the command name that are not options, in order. */
  positional: Array<{ name: string; description: string }>;
  options: OptionSpec[];
  /** What the command prints on standard output and on standard error. */
  output: string;
  /** Files the command writes, or "none". */
  sideEffects: string;
  notes: string[];
  examples: ExampleSpec[];
  /**
   * Checks of this command beyond the known options and the number of positional words.
   * Returns what is wrong, or null.
   */
  check?(positional: readonly string[], flags: ReadonlyMap<string, string>): string | null;
}

export const EXIT_OK = 0;
export const EXIT_MAP_ERRORS = 1;
export const EXIT_USAGE = 2;

/** The exit codes, for the help texts. */
export const EXIT_CODES: ReadonlyArray<readonly [number, string]> = [
  [EXIT_OK, "success"],
  [
    EXIT_MAP_ERRORS,
    'the map has errors, a rule with "severity: error" is broken, or a sequence was asked for a tag without numbered links',
  ],
  [EXIT_USAGE, "wrong usage: an unknown command or option, a missing or malformed value"],
];

const ROOT = {
  name: "<root.yaml>",
  description: "The root file of the map. Included files are found from it.",
};
const CONFIG_OPTION: OptionSpec = {
  name: "config",
  value: "<settings.yaml>",
  description: 'Viewer settings (YAML) that win over the "config" section of the root file.',
};

/** Every command, in the order of the help. */
export const COMMANDS: readonly CommandSpec[] = [
  {
    name: "compile",
    summary:
      "Compile a map: check the YAML files and write the JSON the viewer loads, or one HTML page.",
    positional: [ROOT],
    options: [
      { name: "out", value: "<map.json>", description: "Write the compiled map as JSON." },
      {
        name: "html",
        value: "<page.html>",
        description:
          "Write one self-contained HTML page with the viewer and the map; it needs no server.",
      },
      CONFIG_OPTION,
      {
        name: "no-layout",
        description: "Leave the stored layout out; the viewer computes it when loading.",
      },
    ],
    output:
      "Problems on standard error, one per line with the file and a code; then one line of counts.",
    sideEffects: "the files given with --out and --html (their folders are created).",
    notes: [
      "At least one of --out and --html is required.",
      "An error stops the compilation (exit code 1); a warning does not, but the value it names is ignored. Deliver a map with no warnings.",
      'A link that breaks a rule is a warning, and the map is written, so that the break can be seen in the viewer. When the rule has "severity: error", the exit code is 1 all the same.',
    ],
    examples: [
      {
        args: ["compile", "map/pplot.yaml", "--out=out/map.json"],
        correct: true,
        note: "Compile to JSON.",
      },
      {
        args: ["compile", "map/pplot.yaml", "--out=out/map.json", "--html=out/map.html"],
        correct: true,
        note: "JSON and a page in one run.",
      },
      {
        args: ["compile", "map/pplot.yaml"],
        correct: false,
        note: "Nothing to write: give --out or --html.",
      },
      {
        args: ["compile", "map/pplot.yaml", "--out", "out/map.json"],
        correct: false,
        note: 'A long option takes its value after "=", not as the next word.',
      },
    ],
    check: (_positional, flags) =>
      flags.get("out") || flags.get("html") ? null : "Give --out=<file> or --html=<file>.",
  },
  {
    name: "check",
    summary: "Check a map and write nothing: the files, the references, and the rules of the map.",
    positional: [ROOT],
    options: [CONFIG_OPTION],
    output:
      "Problems on standard error, one per line with the file and a code. Then on standard output one line per rule with the number of links that break it, and one line of counts.",
    sideEffects: "none",
    notes: [
      'Exit code 1 when the map has errors, or when a rule with "severity: error" is broken. A broken rule with the default severity is a warning, and the exit code stays 0.',
      "Run it in CI after every change of the map, to keep the system as its rules say.",
    ],
    examples: [
      {
        args: ["check", "map/pplot.yaml"],
        correct: true,
        note: "Check the map and its rules.",
      },
      {
        args: ["check", "map/pplot.yaml", "--out=out/map.json"],
        correct: false,
        note: "check writes nothing: use compile to write the map.",
      },
    ],
  },
  {
    name: "sequence",
    summary:
      "Draw the sequence diagram of a scenario as SVG, the same picture as the viewer's sequence view.",
    positional: [ROOT],
    options: [
      {
        name: "tag",
        value: "<tag>",
        description:
          "The scenario: a tag on numbered links. Several: --tag=a,b. A tag covers the tags below it.",
        required: true,
      },
      {
        name: "depth",
        value: "<n>",
        description: "The level of the participants: 0 is the top level of the map.",
        default: "the coarsest level with two participants (for example the services)",
      },
      {
        name: "theme",
        value: "light|dark",
        description: "The look of the picture.",
        default: "light",
      },
      {
        name: "out",
        value: "<file.svg>",
        description: "Write the SVG to a file.",
        default: "print the SVG",
      },
      {
        ...CONFIG_OPTION,
        description:
          'Viewer settings (YAML); the "sequence" section sets the column width and the row height.',
      },
    ],
    output: "The SVG on standard output, unless --out is given. Problems on standard error.",
    sideEffects: "the file given with --out (its folder is created).",
    notes: [
      "A tag without numbered links is an error (exit code 1) that lists the scenarios of the map.",
      "Use it to check a scenario while writing it: the order, the returns and the blocks show at once.",
    ],
    examples: [
      {
        args: ["sequence", "map/pplot.yaml", "--tag=scenario/checkout", "--out=out/checkout.svg"],
        correct: true,
        note: "One scenario as a file.",
      },
      {
        args: ["sequence", "map/pplot.yaml", "--tag=scenario", "--depth=2", "--theme=dark"],
        correct: true,
        note: "Every scenario below `scenario`, at level 2, dark, printed.",
      },
      {
        args: ["sequence", "map/pplot.yaml"],
        correct: false,
        note: "The scenario is missing: give --tag.",
      },
      {
        args: ["sequence", "map/pplot.yaml", "--tag=scenario/checkout", "--depth=services"],
        correct: false,
        note: "--depth is a number.",
      },
    ],
    check: (_positional, flags) => {
      const tags = (flags.get("tag") ?? "").split(",").filter((tag) => tag.trim() !== "");
      const depth = flags.get("depth");
      const theme = flags.get("theme");
      if (tags.length === 0) return "Give --tag=<tag>: the scenario to draw.";
      if (depth !== undefined && !/^\d+$/.test(depth))
        return "--depth must be a whole number, 0 or more.";
      if (theme !== undefined && theme !== "light" && theme !== "dark")
        return "--theme must be light or dark.";
      return null;
    },
  },
  {
    name: "schema",
    summary: "Print the JSON Schema of the source files (YAML) or of the compiled map (JSON).",
    positional: [
      {
        name: "source|map",
        description: "Which format: the files you write, or the compiled JSON.",
      },
    ],
    options: [
      {
        name: "out",
        value: "<file>",
        description: "Write the schema to a file.",
        default: "print it",
      },
    ],
    output: "The schema as JSON on standard output, unless --out is given.",
    sideEffects: "the file given with --out (its folder is created).",
    notes: [
      "Start each YAML file with `# yaml-language-server: $schema=<path>` so that editors check it while you type.",
    ],
    examples: [
      {
        args: ["schema", "source", "--out=schemas/pplot-source.schema.json"],
        correct: true,
        note: "Write the source schema.",
      },
      { args: ["schema", "yaml"], correct: false, note: 'Only "source" and "map" exist.' },
    ],
    check: (positional) =>
      positional[0] === "source" || positional[0] === "map"
        ? null
        : `Give "source" (the YAML files) or "map" (the compiled JSON), not "${positional[0]}".`,
  },
  {
    name: "docs",
    summary: "Print one of the documents for map authors, as Markdown: the ones of this version.",
    positional: [
      {
        name: Object.keys(BUILT_IN_DOCUMENTS).join("|"),
        description: Object.entries(BUILT_IN_DOCUMENTS)
          .map(([name, document]) => `${name}: ${document.what}`)
          .join("; "),
      },
    ],
    options: [],
    output: "The document on standard output.",
    sideEffects: "none",
    notes: ["Read them in this order before writing a map: guide, recipes, method."],
    examples: [
      { args: ["docs", "guide"], correct: true, note: "The reference of the format." },
      { args: ["docs", "all"], correct: false, note: "One document at a time, by its name." },
    ],
    check: (positional) =>
      Object.hasOwn(BUILT_IN_DOCUMENTS, positional[0]!)
        ? null
        : `Give one of: ${Object.keys(BUILT_IN_DOCUMENTS).join(", ")}.`,
  },
  {
    name: "config",
    summary:
      "Print every viewer setting with its default, range and meaning, as a YAML settings file.",
    positional: [],
    options: [],
    output:
      "YAML on standard output; usable as a settings file for --config or the `config` section.",
    sideEffects: "none",
    notes: ["Change only the settings you need; anything left out keeps its default."],
    examples: [
      { args: ["config"], correct: true, note: "Print all settings." },
      {
        args: ["config", "--out=settings.yaml"],
        correct: false,
        note: "config takes no options: redirect the output.",
      },
    ],
  },
];

/** The words of a command line: options by name, and the other words in order. */
export function parseArgs(args: readonly string[]): {
  flags: Map<string, string>;
  positional: string[];
} {
  const flags = new Map<string, string>();
  const positional: string[] = [];
  for (const arg of args) {
    if (arg.startsWith("--")) {
      const cut = arg.indexOf("=");
      flags.set(cut < 0 ? arg.slice(2) : arg.slice(2, cut), cut < 0 ? "" : arg.slice(cut + 1));
    } else {
      positional.push(arg);
    }
  }
  return { flags, positional };
}

/**
 * Checks a command line against the table. Returns the command to run, or what is wrong.
 * The help options are not commands; the caller handles them first.
 */
export function checkArgs(
  args: readonly string[],
): { command: CommandSpec; positional: string[]; flags: Map<string, string> } | { error: string } {
  const { flags, positional } = parseArgs(args);
  const [name, ...rest] = positional;
  const command = COMMANDS.find((entry) => entry.name === name);
  if (!command) return { error: name ? `Unknown command: ${name}` : "Give a command." };
  if (rest.length !== command.positional.length) {
    const expected = command.positional.map((word) => word.name).join(" ");
    return { error: `${command.name} takes ${expected || "no other words"}.` };
  }
  const known = new Set(command.options.map((option) => option.name));
  for (const [option, value] of flags) {
    if (!known.has(option)) return { error: `Unknown option: --${option}` };
    const spec = command.options.find((entry) => entry.name === option)!;
    if (spec.value && value === "")
      return { error: `--${option} needs a value: --${option}=${spec.value}` };
  }
  const problem = command.check?.(rest, flags) ?? null;
  return problem ? { error: problem } : { command, positional: rest, flags };
}

/** How a command is written, with its options: one line. */
function synopsis(command: CommandSpec): string {
  const words = command.positional.map((word) => word.name);
  const options = command.options.map((option) => {
    const flag = option.value ? `--${option.name}=${option.value}` : `--${option.name}`;
    return option.required ? flag : `[${flag}]`;
  });
  return ["pplot", command.name, ...words, ...options].join(" ");
}

/** The short help: every command with its options, and the exit codes. */
export function usageText(): string {
  const lines = ["Usage:"];
  for (const command of COMMANDS) lines.push(`  ${synopsis(command)}`);
  for (const command of COMMANDS) {
    lines.push("", `${command.name}: ${command.summary}`);
    for (const option of command.options) {
      const flag = option.value ? `--${option.name}=${option.value}` : `--${option.name}`;
      const fallback = option.default ? ` Default: ${option.default}.` : "";
      lines.push(`  ${flag.padEnd(26)} ${option.description}${fallback}`);
    }
  }
  lines.push(
    "",
    "  --help                     Show this text.",
    "  --llm-help[=json]          A complete guide for coding agents (Markdown, or JSON).",
    "",
    `Exit codes: ${EXIT_CODES.map(([code, meaning]) => `${code} ${meaning}`).join("; ")}.`,
  );
  return lines.join("\n");
}

// ---- The guide for agents ----------------------------------------------------------

/** A short name of the type a schema allows, for the field reference. */
function typeName(schema: Schema): string {
  if (typeof schema.$ref === "string") return schema.$ref.replace("#/$defs/", "");
  if (Array.isArray(schema.enum)) return schema.enum.join(" | ");
  if ("const" in schema) return JSON.stringify(schema.const);
  if (Array.isArray(schema.anyOf)) return (schema.anyOf as Schema[]).map(typeName).join(" or ");
  const types = Array.isArray(schema.type) ? schema.type : schema.type ? [schema.type] : [];
  // Numbers and true or false are turned into text, so such a field is plain text.
  if (["string", "number", "boolean"].every((type) => types.includes(type))) return "text";
  if (types.includes("array") && schema.items) {
    const item = typeName(schema.items as Schema);
    return item.includes(" or ") ? `list of (${item})` : `list of ${item}`;
  }
  if (types.includes("object")) {
    if (schema.properties) return `{ ${Object.keys(schema.properties as Schema).join(", ")} }`;
    if (typeof schema.additionalProperties === "object") {
      return `mapping of name to ${typeName(schema.additionalProperties as Schema)}`;
    }
    return "mapping (free data)";
  }
  return types.length > 0 ? types.join(" or ") : "any value";
}

/** One part of the format as a list of its fields: name, type, required, meaning. */
function fieldList(part: Schema): string[] {
  const required = new Set((part.required ?? []) as string[]);
  return Object.entries(part.properties as Record<string, Schema>).map(([name, field]) => {
    const type = name === "config" ? "settings (print them with `pplot config`)" : typeName(field);
    const must = required.has(name) ? ", required" : "";
    return `- \`${name}\` (${type}${must}): ${field.description ?? ""}`;
  });
}

/** A complete small map. The tests compile it, so it is always valid. */
export const EXAMPLE_MAP = `# yaml-language-server: $schema=schemas/pplot-source.schema.json
pplot: 1
title: Online shop
perspectives:
  - { id: overview, label: Overview }
  - { id: pay, label: Customer pays, tags: [scenario/pay], sequence: true }
tags:
  - id: scenario
    label: Scenarios
    children:
      - id: pay
        label: Customer pays
        steps:
          - { from: web, to: shop/api/PayController, kind: calls, label: POST /pay, returns: receipt }
          - { from: shop/api/PayController, to: bank, kind: calls, label: charge, returns: code }
          - { from: shop/api/PayController, to: shop/db/payments, kind: writes }
          - { from: shop/api/PayController, to: shop/events/payment-made, kind: publishes, async: true }
nodes:
  - { id: web, kind: external, summary: The customer's browser. }
  - { id: bank, kind: external, summary: The payment provider. }
  - id: shop
    kind: area
    summary: Sells products and takes payments.
    children:
      - id: api
        kind: service
        summary: Takes orders and payments.
        owner: Shop team
        children:
          - { id: PayController, kind: class }
      - { id: mail, kind: service, summary: Sends receipts. }
      - id: db
        kind: database
        children:
          - { id: payments, kind: table, fields: { id: uuid, amount: numeric } }
      - id: events
        kind: queue
        children:
          - { id: payment-made, kind: topic }
links:
  - { from: shop/events/payment-made, to: shop/mail, kind: consumes, label: PaymentMade }
`;

/** The parts of the source format, in the order of the reference, with a title each. */
const FORMAT_PARTS: ReadonlyArray<readonly [title: string, def: string | null]> = [
  ["A file (the root file, or a file it includes)", null],
  ["A node (`nodes`, and `children` of a node)", "node"],
  ["A link (`links`, and each step of a scenario)", "link"],
  ["A block of steps (an entry of `steps`)", "block"],
  ["A tag declaration (`tags`)", "tag"],
  ["A perspective (`perspectives`)", "perspective"],
  ["A rule (`rules`)", "rule"],
  ["A selector of a rule (`from`, `to`, `not`, and each entry of `layers`)", "selector"],
  ["A kind (`kinds`)", "kind"],
  ["The look of a link kind (`linkKinds`)", "linkKind"],
];

/** Rules that are easy to get wrong. */
const PITFALLS: readonly string[] = [
  'An `id` is one segment: letters, digits, "_", "." and "-". The full id is the path from the top joined by "/" (`shop/api/PayController`). Links use full ids.',
  'In a file included `under` a node, references are relative to that node; start one with "/" to count from the top.',
  "A message through a broker is two links: producer → topic (`publishes`), topic → consumer (`consumes`). Never producer → consumer.",
  "A tag on even one link makes it a scenario: picking it shows only the tagged links. Put tags that mark sets of nodes (team, technology, pii) on nodes only.",
  "In a scenario, a response is not a step: write `returns` on the call. Mark every message `async: true`, or the sequence shows the sender waiting.",
  "Steps are real links: they count in merged arrows and in the layout. Do not repeat a link that already exists under `links:`; give it `tags` and `step` instead.",
  "Write `weight` only on purpose; sizes follow the content.",
  "The top level takes no layout hints: wrap the system in one `area` and give the hints to it.",
  "Search matches labels and ids only: put the words readers type into the label.",
  "Unknown fields are warnings and are ignored, so a misspelt field does nothing. Deliver with no warnings.",
  'Long options take their value after "=": `--out=map.json`. Run the commands through `just pplot ...`: the compiler needs Bun, which runs in Docker.',
];

/** The documents to read next: the built-in ones (`pplot docs`), then the schemas. */
const DOCUMENTS: ReadonlyArray<readonly [what: string, where: string]> = [
  ...Object.entries(BUILT_IN_DOCUMENTS).map(
    ([name, document]) => [`\`pplot docs ${name}\` (${document.path})`, document.what] as const,
  ),
  [
    "`pplot schema source` (schemas/pplot-source.schema.json)",
    "the JSON Schema of the source files",
  ],
  ["`pplot schema map` (schemas/pplot-map.schema.json)", "the JSON Schema of the compiled map"],
];

/** A command line as it is typed, with `just` in front (how this repository runs it). */
const typed = (args: readonly string[]) => `just pplot ${args.join(" ")}`;

/** The guide for coding agents: everything needed to write a correct map with this tool. */
export function llmHelp(): string {
  const schema = sourceSchema();
  const defs = schema.$defs as Record<string, Schema>;
  const out: string[] = [
    "# pplot: guide for coding agents",
    "",
    "pplot shows a system as one zoomable map: nested items (services, modules, tables, hosts) with links between them, in a web component (`<pplot-map>`). Maps are written as YAML files and compiled to the JSON the viewer loads, or to one self-contained HTML page. A scenario (numbered steps) also shows as a sequence diagram.",
    "",
    "## Concepts",
    "",
    "- **Nodes form a tree.** A node with `children` is a container. The tree is what the reader always sees: containers open as the reader zooms in. Give a container 3 to 12 children.",
    "- **Links** join two nodes, from the one that acts to the one acted on. Join the most specific nodes you know; the viewer merges them into arrows between containers when zoomed out.",
    `- **Kinds** decide how a card looks (mark, tone, shape). Built-in: ${Object.keys(BUILT_IN_KINDS).join(", ")}. Declare your own under \`kinds\`, extending a built-in one.`,
    "- **Tags** are paths (`team/payments`). On nodes they mark sets; on links they make scenarios. A scenario's `steps` become numbered links; blocks frame loops, options, parallel calls and outcomes.",
    "- **Perspectives** are named presets of tags, link-kind filters, a start node and the sequence view, chosen from a menu.",
    "- **Layout is automatic:** a grid without links, a flow with links, lanes when children have a `lane`. There are no coordinates.",
    "- **A map states only what you can point at** in the system's sources. Never guess a node or a link.",
    "",
    "## Workflow",
    "",
    "1. Write a plan: purpose, reader, questions, tree, link kinds, scenarios, perspectives, sources (docs/describing-systems.md, section 1).",
    "2. Write the root file and one file per large unit; compile after each step.",
    `3. Compile until there are no errors and no warnings: \`${typed(["compile", "<root.yaml>", "--out=out/map.json"])}\`.`,
    `4. Check each scenario as a picture: \`${typed(["sequence", "<root.yaml>", "--tag=scenario/<name>"])}\`.`,
    "5. Make the page and read every level as the reader would: `just html <root.yaml>`.",
    "",
    "## Commands",
    "",
  ];
  for (const command of COMMANDS) {
    out.push(
      `### ${command.name}`,
      "",
      command.summary,
      "",
      "```text",
      synopsis(command),
      "```",
      "",
    );
    for (const word of command.positional) out.push(`- \`${word.name}\`: ${word.description}`);
    for (const option of command.options) {
      const flag = option.value ? `--${option.name}=${option.value}` : `--${option.name}`;
      const fallback = option.default ? ` Default: ${option.default}.` : "";
      const must = option.required ? " Required." : "";
      out.push(`- \`${flag}\`: ${option.description}${must}${fallback}`);
    }
    out.push(`- Output: ${command.output}`, `- Writes: ${command.sideEffects}`);
    for (const note of command.notes) out.push(`- ${note}`);
    out.push("", "Examples:", "");
    for (const example of command.examples) {
      const mark = example.correct ? "Correct" : "Wrong";
      out.push(`- ${mark}: \`${typed(example.args)}\`. ${example.note}`);
    }
    out.push("");
  }
  out.push("## Exit codes", "");
  for (const [code, meaning] of EXIT_CODES) out.push(`- ${code}: ${meaning}`);
  out.push(
    "",
    "The program reads no environment variables.",
    "",
    "## Fields of the source format",
    "",
  );
  out.push("Generated from the source schema; every other field is reported as unknown.", "");
  for (const [title, def] of FORMAT_PARTS) {
    out.push(`### ${title}`, "", ...fieldList(def === null ? schema : defs[def]!), "");
  }
  out.push("## A complete example", "", "```yaml", EXAMPLE_MAP.trimEnd(), "```", "");
  out.push("## Mistakes to avoid", "", ...PITFALLS.map((rule) => `- ${rule}`), "");
  out.push(
    "## Read next",
    "",
    "Each is printed by the command, and lies at the path in the pplot repository:",
    "",
  );
  for (const [where, what] of DOCUMENTS) out.push(`- ${where}: ${what}`);
  return `${out.join("\n")}\n`;
}

/** The facts of `llmHelp` as data, for tools. */
export function llmHelpJson(): string {
  const commands = COMMANDS.map(({ check: _check, ...rest }) => rest);
  return JSON.stringify(
    {
      tool: "pplot",
      commands,
      exitCodes: EXIT_CODES.map(([code, meaning]) => ({ code, meaning })),
      exampleMap: EXAMPLE_MAP,
      pitfalls: PITFALLS,
      documents: DOCUMENTS.map(([where, what]) => ({ where, what })),
      sourceSchema: sourceSchema(),
    },
    null,
    2,
  );
}
