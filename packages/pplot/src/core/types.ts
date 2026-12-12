/**
 * Data types of a compiled map: the plain JSON that the viewer loads.
 *
 * A compiled map is a flat list of nodes (a tree through `parentId`), a list of links between
 * nodes, a table of kinds, and optionally a precomputed layout.
 */
import type { ArrowMode } from "./arrows";
import type { ConfigOverrides } from "./config";
import type { ReachDirection } from "./reach";

/**
 * Full id of a node: the local ids from the top of the tree, joined by "/".
 * Example: "shop/order-service/domain/Order".
 */
export type NodeId = string;

/** Hints that an author gives to the layout of one container. All are optional. */
export interface LayoutHints {
  /** Name of a registered layout strategy, for example "grid". */
  strategy?: string;
  /**
   * Main flow direction, used by link-aware strategies. "up" is for the tree strategy: its
   * links point from the child to the parent, and the parent is still drawn on top.
   */
  direction?: "right" | "down" | "up";
  /** Fixed number of columns for the grid strategy. */
  columns?: number;
  /** The order of the lanes, for the lanes strategy. Lanes that are not listed follow. */
  lanes?: string[];
  /**
   * "forward": the lanes are the stages of a flow, and every link between two children must
   * go to a later lane. A link within one lane or to an earlier lane is a warning.
   */
  flow?: "forward";
}

/** One item on the map. A node with children is a container. */
export interface MapNode {
  id: NodeId;
  /** Full id of the parent. Absent for a top-level node. */
  parentId?: NodeId;
  /** Text shown on the card. Defaults to the last segment of the id. */
  label?: string;
  /** Name of a kind from the kind table. Drives the mark and the surface. */
  kind?: string;
  /** A second line under the title, for example a technology or an owner. */
  subtitle?: string;
  /** A short value shown at the right of the title, for example a version or a score. */
  badge?: string;
  /** Colour of the badge. Defaults to a neutral colour. */
  badgeTone?: Tone;
  /** A bar of coloured parts, for proportions such as "healthy, at risk, broken". */
  bar?: BarPart[];
  /** Small counters in the card's footer, for example { label: "endpoints", value: 12 }. */
  stats?: Stat[];
  /** Short text shown at medium detail. */
  summary?: string;
  /**
   * How the item is doing: "ok", "warn", "error" or "off". Shown as a small coloured dot
   * beside the title, which can be read on a card that is too small for text.
   */
  status?: string;
  /** Who the item belongs to. Shown as a chip with initials at the bottom of the card. */
  owner?: Owner;
  /** The lane of the node inside its container, for example "ingest". See the lanes layout. */
  lane?: string;
  /**
   * The full id of the node this one is a running copy of: a container of the C4 model
   * deployed on a server. The panels join the two; the compiler fills in what the copy
   * does not set (label, kind, subtitle, summary, doc, url, owner) from the original.
   */
  instanceOf?: NodeId;
  /** A list of named parts shown on the card: the columns of a table, the members of a class. */
  fields?: Field[];
  /** The file type for the chip on a file's card, for example "ts". Default: the extension of the label. */
  icon?: string;
  /** Longer text shown in the detail panel. */
  doc?: string;
  url?: string;
  tags?: string[];
  /** Relative size among siblings. 1 when absent. */
  weight?: number;
  /** Free data, passed through to events untouched. */
  meta?: Record<string, unknown>;
  layout?: LayoutHints;
}

/** One part of a card's bar. Parts are drawn in order, each as wide as its share of the total. */
export interface BarPart {
  value: number;
  tone?: Tone;
  /** What the part stands for, for example "passed". Shown in the tooltip and the detail panel. */
  label?: string;
}

/** Who an item belongs to: a team or a person. */
export interface Owner {
  name: string;
  /** The letters on the card's chip. Default: the first letters of the first two words of the name. */
  initials?: string;
  /** A page about the owner, for example the team in another system. Only http and https are used. */
  url?: string;
}

/** One footer counter of a card. */
export interface Stat {
  label: string;
  value: string | number;
}

/** A directed relation between two nodes. */
export interface MapLink {
  from: NodeId;
  to: NodeId;
  /** For example "calls", "publishes", "reads". */
  kind?: string;
  /** Caption drawn on the arrow. */
  label?: string;
  /** How the two ends talk, for example "HTTP", "gRPC" or "Kafka". */
  protocol?: string;
  /** Comments: longer text shown in the detail panel. */
  description?: string;
  /** An example of what is sent: text, or any JSON value. Shown as formatted text in the panel. */
  payload?: unknown;
  /** Default 1. Weights are summed when links are merged. */
  weight?: number;
  /** Tags of the link, for example the scenarios it takes part in: "scenario/checkout". */
  tags?: string[];
  /** The position of this link in the order of a scenario: 1 for the first call, and so on. */
  step?: number;
  /**
   * What comes back to the caller, for example "order id". The sequence view draws a
   * return arrow for it. An empty text gives a return arrow without a caption.
   */
  returns?: string;
  /** True when the caller does not wait for the target: a message to a queue, an event. */
  async?: boolean;
  /**
   * When the link happens: the case in which data goes this way, or the guard of a
   * transition. Shown in brackets on the arrow; the reader can pick conditions in the map key.
   */
  when?: string;
  /** The event that triggers a transition of a state machine, for example "pay". */
  event?: string;
  /** What a transition does, for example "reserve()". Shown after a "/". */
  action?: string;
  /**
   * Short texts shown at the two ends of the arrow, for example the cardinality of a
   * reference: `fromEnd: "0..*"`, `toEnd: "1"`.
   */
  fromEnd?: string;
  toEnd?: string;
  meta?: Record<string, unknown>;
}

/** A declared tag. Declaring a tag is optional; it gives the tag a label and a place in the order. */
export interface TagDef {
  /** The full path of the tag, for example "scenario/checkout". */
  id: string;
  label?: string;
  description?: string;
  /** Parts of the tag's scenario that the sequence view frames: loops, options, branches. */
  blocks?: StepBlock[];
}

/** What a block of steps means. */
export type BlockKind = "parallel" | "optional" | "loop" | "alternative";

/**
 * A part of a scenario, given by the step numbers it covers. The sequence view draws it as a
 * frame around its rows. Outer blocks come before the blocks inside them.
 */
export interface StepBlock {
  kind: BlockKind;
  /** The condition or the repetition, for example "for each item". */
  label?: string;
  /** The first and the last step number it covers. */
  first: number;
  last: number;
  /**
   * A block with several branches (two calls at the same time, or two possible outcomes):
   * the step number where each branch begins, the first branch included, with its label.
   */
  branches?: Array<{ first: number; label?: string }>;
}

/**
 * A perspective as it is written in a map: a named way to look at the map. Every field but
 * `id` is optional. See `core/perspectives.ts`.
 */
export interface PerspectiveDef {
  id: string;
  label?: string;
  description?: string;
  /** The tags in focus. */
  tags?: string[];
  /** Link kinds to switch off. "" stands for links without a kind. */
  hiddenKinds?: string[];
  /** The only link kinds to show. Use this or `hiddenKinds`, not both. */
  onlyKinds?: string[];
  /** The node the view starts on. Without it, the view starts on the whole map. */
  focus?: NodeId;
  /** The conditions in focus (see `MapLink.when`). */
  conditions?: string[];
  /** The rules in focus, by id: the links that break them stay bright. */
  rules?: string[];
  /** True to open the scenario in focus as a sequence. */
  sequence?: boolean;
  /** Which arrows to draw (see `ArrowMode`). Without it, the map's own mode is used. */
  arrows?: ArrowMode;
  /** A container with lanes: the perspective opens its lanes as paths. */
  paths?: NodeId;
  /** A question about the links of one node: what it reaches, or the path to another node. */
  reach?: ReachDef;
  /** A container: the perspective opens the matrix of the links between its children. */
  matrix?: NodeId;
}

/**
 * A question about the links of one node, as it is written (see `core/reach.ts`). Without
 * `to`: what the node leads to and what leads to it. With `to`: the path between the two.
 */
export interface ReachDef {
  node: NodeId;
  /** Which way to follow the links. Default "both". Not used with `to`. */
  direction?: ReachDirection;
  /** The largest number of links from the node. Without it, any number. Not used with `to`. */
  depth?: number;
  /** A second node: the question is then the path between the two nodes. */
  to?: NodeId;
}

/**
 * Which nodes a rule speaks about, as it is written. Every field that is given must hold.
 * A field holds for a node when the node, or a container around it, has the value; a list
 * holds when one of its values does.
 */
export interface RuleSelector {
  /** The kind of the node, as written on it. */
  kind?: string | string[];
  /** A tag of the node. A tag also stands for the tags below it. */
  tag?: string | string[];
  /** A node: it holds for that node and for everything inside it. */
  id?: NodeId | NodeId[];
  /** The nodes that the inner selector does not hold for. */
  not?: RuleSelector;
}

/**
 * A rule as it is written in a map: something the links must not do. It has exactly one of
 * `deny`, `layers` and `cycles`. See `core/rules.ts`.
 */
export interface RuleDef {
  id: string;
  /** One sentence that says what must hold. */
  description?: string;
  /** "error": the command line fails when the rule is broken. Default "warning". */
  severity?: "warning" | "error";
  /** No link may go from the nodes of `from` to the nodes of `to`. `link` names link kinds. */
  deny?: { from?: RuleSelector; to?: RuleSelector; link?: string | string[] };
  /** Layers from the top: no link may go from a layer to a layer written before it. */
  layers?: RuleSelector[];
  /** A container: its children must not lead to each other in a circle. */
  cycles?: NodeId;
  /** Only the links with both ends inside this node are checked. */
  within?: NodeId;
}

/** Shape of the small mark drawn next to a card's label. */
export type MarkShape = "square" | "circle" | "diamond" | "triangle" | "bar" | "ring" | "person";

/** Named colour of a mark. The theme maps a tone to a real colour. */
export type Tone = "teal" | "amber" | "purple" | "blue" | "coral" | "gray";

/** "card" is a white card. "tint" is a pale coloured background, used for areas. */
export type Surface = "card" | "tint";

/**
 * How a card is drawn. The body is always a rounded rectangle, so text, arrows and clicks
 * work the same for every shape; the shape adds what makes the kind recognisable.
 * "cylinder": a lid line, for stores of data. "table": a header band and a list of fields.
 * "document": a folded corner and a file-type chip. "pill": strongly rounded corners, for
 * channels. "dashed": a dashed border, for things outside the system.
 */
export type CardShape =
  | "card"
  | "cylinder"
  | "table"
  | "document"
  | "pill"
  | "dashed"
  | "dot"
  | "ring"
  | "diamond";

/** One line of a node's field list: a column of a table, a member of a class. */
export interface Field {
  name: string;
  /** Shown at the right, quieter: a data type, a return type, a note. */
  type?: string;
}

/** A kind as an author writes it: every field is optional and can be inherited. */
export interface KindDef {
  /** Name of the kind to inherit unset fields from. Defaults to "group". */
  extends?: string;
  mark?: MarkShape;
  tone?: Tone;
  surface?: Surface;
  shape?: CardShape;
}

/** The look of the arrows of one link kind, as an author writes it. See `core/link-kinds.ts`. */
export interface LinkKindDef {
  line?: "solid" | "dashed" | "dotted";
  head?: "filled" | "open" | "none";
}

/** A kind with every field filled in. */
export interface ResolvedKind {
  name: string;
  mark: MarkShape;
  tone: Tone;
  surface: Surface;
  shape: CardShape;
}

/**
 * A rectangle as four numbers. This is a "labelled tuple": a fixed-length array whose
 * positions have names for documentation only.
 */
export type Rect4 = [x: number, y: number, w: number, h: number];

/** A stored layout. Every rectangle is a fraction (0 to 1) of the parent's rectangle. */
export interface LayoutJson {
  /** Width divided by height of the invisible root rectangle. */
  rootRatio: number;
  rects: Record<NodeId, Rect4>;
}

/** The whole document that the viewer loads. */
export interface CompiledMap {
  version: 1;
  title?: string;
  nodes: MapNode[];
  links?: MapLink[];
  kinds?: Record<string, KindDef>;
  /** The look of the arrows of each link kind that has a style. */
  linkKinds?: Record<string, LinkKindDef>;
  layout?: LayoutJson;
  /** Declared tags, in display order. Tags that are only used need no declaration. */
  tags?: TagDef[];
  /** Named ways to look at the map, in the order of the menu. */
  perspectives?: PerspectiveDef[];
  /**
   * What the links of the map must not do (see `core/rules.ts`). The links that break a
   * rule are reported, and the viewer can show them.
   */
  rules?: RuleDef[];
  /**
   * Which arrows the map starts with: "all" (the default), "processes" (only those of the
   * chosen processes) or "none". The reader can change it.
   */
  arrows?: ArrowMode;
  /** Settings of the viewer that this map changes. Anything left out keeps its default. */
  config?: ConfigOverrides;
}

/** Machine-readable reason of a problem. Stable, so a host page can react to it. */
export type ProblemCode =
  | "bad-shape"
  | "unsupported-version"
  | "bad-id"
  | "duplicate-id"
  | "missing-parent"
  | "parent-cycle"
  | "id-path-mismatch"
  | "unknown-link-end"
  | "link-not-drawable"
  | "unknown-kind"
  | "kind-cycle"
  | "bad-kind"
  | "bad-weight"
  | "bad-status"
  | "flow-backward"
  | "bad-link-kind"
  | "bad-instance"
  | "bad-arrows"
  | "bad-layout"
  | "unknown-layout"
  | "bad-config"
  | "bad-perspective"
  | "bad-rule"
  | "rule-broken"
  | "load-failed";

/** One finding about a map. An "error" makes the map unusable; a "warning" does not. */
export interface Problem {
  severity: "error" | "warning";
  code: ProblemCode;
  /** One sentence for a person, naming the id concerned. */
  message: string;
  nodeId?: NodeId;
  /** Position of the link in the `links` list. */
  linkIndex?: number;
  /** For "rule-broken": the id of the rule. */
  ruleId?: string;
}

/**
 * Result of validation. This is a "discriminated union": check `ok` first, and TypeScript
 * then knows whether `map` exists.
 */
export type ValidationResult =
  | { ok: true; map: CompiledMap; problems: Problem[] }
  | { ok: false; problems: Problem[] };
