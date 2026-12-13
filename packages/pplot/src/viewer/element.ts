/**
 * The <pplot-map> custom element: owns the canvas, the map data, the camera and the frame
 * loop, and connects them to the page.
 */
import {
  anchorPlacement,
  applyPan,
  applyZoom,
  type Camera,
  fitNode,
  initialCamera,
  MAX_ANCHOR_WIDTH_PX,
  MIN_ROOT_VIEW_FRACTION,
  nodePlacement,
  normalizeAnchor,
  ratioOf,
  type Viewport,
} from "../core/camera";
import type { ScreenBox } from "../core/clearance";
import {
  type ConditionInfo,
  conditionsOf,
  linkCaption,
  marksOfConditions,
} from "../core/conditions";
import {
  type ConfigOverrides,
  DEFAULT_CONFIG,
  overridesSection,
  type PplotConfig,
  resolveConfig,
} from "../core/config";
import { hitTest, locationOf } from "../core/detail";
import { safeHref } from "../core/href";
import { clamp } from "../core/geometry";
import { type MinimapNode, minimapNodes, moveToShow, pathTo, viewOnMap } from "../core/minimap";
import { crossingCounts, outlineRows, rowLinks, withAncestors } from "../core/outline";
import { dependencyMatrix, matrixContainerOf } from "../core/matrix";
import { lanePaths, pathsContainerOf } from "../core/paths";
import { easeInOut, type Flight, flightBetween } from "../core/flight";
import {
  CURSOR_KEYS,
  type HotkeyAction,
  hotkeyAction,
  KEY_HELP,
  keyAction,
} from "../core/keyboard";
import { kindOf, resolveKinds, SYMBOL_SHAPES } from "../core/kinds";
import { type LinkStyle, readLinkKinds } from "../core/link-kinds";
import { findNodes, SEARCH_HELP } from "../core/search";
import { type LayoutTable, resolveLayout } from "../core/layout/compute";
import {
  buildLinks,
  emphasisFor,
  emphasisForNodes,
  emphasisForPair,
  linksOfPair,
  FramePlacements,
  groupLinks,
  isAncestorOrSelf,
  type LinkGroup,
  type LinkMarks,
  type LinkTable,
  siblingLinks,
} from "../core/links";
import {
  ARROW_MODE_LABELS,
  type ArrowMode,
  drawnLinks,
  isArrowMode,
  nextArrowMode,
  type ProcessInfo,
  processesOf,
} from "../core/arrows";
import { hiddenKindsOf, type Perspective, readPerspectives } from "../core/perspectives";
import {
  answerReach,
  marksOfReach,
  type ReachAnswer,
  type ReachQuery,
  type ReachSpec,
  readReach,
} from "../core/reach";
import {
  checkRules,
  marksOfRules,
  type Rule,
  type RuleReport,
  readRules,
  ruleText,
} from "../core/rules";
import { scenarioSequence } from "../core/sequence";
import { ownerOf, STATUS_LABELS, statusOf } from "../core/status";
import { buildTagTree, isChosen, marksOfTags, normalizeTag, type TagTree } from "../core/tags";
import { buildIndex, labelOf, lowestCommonAncestor, type MapIndex, ROOT } from "../core/tree";
import type {
  CompiledMap,
  MapLink,
  MapNode,
  MarkShape,
  NodeId,
  Problem,
  ReachDef,
  ResolvedKind,
} from "../core/types";
import { validateMap } from "../core/validate";
import { attachInput } from "./input";
import { CrumbMenu } from "./crumb-menu";
import { OutlineView } from "./outline-view";
import { matrixSvg } from "./matrix-export";
import { buildMatrixView, describeMatrix, matrixCss, matrixSummary } from "./matrix-view";
import { pathsSvg } from "./paths-export";
import { buildPathsView, describePaths, pathsCss } from "./paths-view";
import { ProcessBar } from "./process-bar";
import { ReachBar, type ReachBarState, reachSummary } from "./reach-bar";
import { type Ctx2D, createRenderCaches, drawFrame } from "./render";
import { sequenceSvg } from "./sequence-export";
import { buildSequenceView, describeSequence, SVG_NS, sequenceCss } from "./sequence-view";
import {
  type ArrowShape,
  arrowAt,
  drawHiddenParts,
  drawLinks,
  type EdgeLabel,
  edgeLabelAt,
  type HiddenPart,
} from "./render-links";
import { TreeMirror, VISUALLY_HIDDEN } from "./mirror";
import { observeSurface } from "./surface";
import { LIGHT_THEME, readTheme, type Theme, type ThemeMode, themeCss } from "./theme";

/** What the element is currently showing. */
export type MapStatus = "empty" | "loading" | "ready" | "error";

/** Detail of the `data-error` event. */
export interface DataErrorDetail {
  problems: Problem[];
}

/** Detail of the `node-select` and `node-hover` events. `node` is null when nothing is selected or hovered. */
export interface NodeEventDetail {
  id: NodeId | null;
  node: MapNode | null;
}

/** Detail of the `link-select` event. `from` and `to` are null when the selection was cleared. */
export interface LinkEventDetail {
  /** The two nodes the chosen arrow joined on screen. For a merged arrow these are containers. */
  from: NodeId | null;
  to: NodeId | null;
  /** The links behind the arrow, as they are in the map data (with their `meta`). */
  links: MapLink[];
}

/** The filters of the map: which link kinds are hidden and which tags are in focus. */
export interface MapFilters {
  /** Link kinds that are switched off. "" stands for links without a kind. */
  hiddenKinds: string[];
  /**
   * The tags in focus. Everything that carries none of them is dimmed. A tag also stands
   * for all tags below it: "scenario" covers "scenario/checkout".
   */
  tags: string[];
  /**
   * The conditions in focus (the `when` of links). The links with one of them stay bright,
   * with their ends; everything else is dimmed.
   */
  conditions: string[];
  /**
   * Which arrows are drawn: "all", "processes" (only those of the chosen processes and of
   * the selected item) or "none" (only those of the selected item).
   */
  arrows: ArrowMode;
  /**
   * The rules in focus, by id (see `rules` of a map). The links that break one of them
   * stay bright, with their ends; everything else is dimmed.
   */
  rules: string[];
}

/** Filters as the element applies them: without `arrows`, the arrow mode stays as it is. */
type FilterChange = Omit<MapFilters, "arrows" | "rules"> & {
  arrows?: ArrowMode | undefined;
  /** Without it, the rules in focus stay as they are. */
  rules?: readonly string[] | undefined;
};

/**
 * A saved view: small, plain data that a page can keep in its URL.
 * The camera is described relative to one node, so a saved view stays valid when other
 * parts of the map change, and it does not depend on the size of the element.
 */
export interface ViewState {
  /** The node the view is described by. Null means the whole map. */
  node: NodeId | null;
  /** Centre of the view inside that node, as fractions of its width and height. */
  x: number;
  y: number;
  /** Width of the view as a fraction of the node's width. Smaller means zoomed in further. */
  w: number;
  /** The selected node, if any. */
  selected?: NodeId | null;
  /** Link kinds that are switched off. "" stands for links without a kind. */
  hiddenKinds?: string[];
  /** The tags in focus: everything without one of them is dimmed. */
  tags?: string[];
  /** The conditions in focus: the links without one of them are dimmed. */
  conditions?: string[];
  /** The rules in focus, by id: the links that break none of them are dimmed. */
  rules?: string[];
  /** Which arrows are drawn, when it is not the map's own mode. */
  arrows?: ArrowMode;
  /** True while the scenario in focus is shown as a sequence, not on the map. */
  sequence?: boolean;
  /** True while the outline of the whole map is open. */
  outline?: boolean;
  /** The container whose lanes are shown as paths, while that view is open. Null closes it. */
  paths?: NodeId | null;
  /**
   * The question about links that is shown: what a node reaches, or the path between two
   * nodes. Null ends it.
   */
  reach?: ReachDef | null;
  /** The container whose children are shown as a matrix of their links. Null closes it. */
  matrix?: NodeId | null;
  /** The id of the perspective that is in use, if one is. */
  perspective?: string;
}

/** Detail of the `perspective-change` event. `perspective` is null when none is in use any more. */
export interface PerspectiveEventDetail {
  perspective: string | null;
}

/** Detail of the `view-change` event. */
export interface ViewChangeDetail {
  view: ViewState;
}

/** Everything derived from one valid map. Rebuilt on every data load. */
interface Scene {
  index: MapIndex;
  layout: LayoutTable;
  kinds: Map<string, ResolvedKind>;
  links: LinkTable;
  /** Screen rectangles for link ends, recomputed every frame. */
  placements: FramePlacements;
  /** The arrows of the current frame. The map object is reused between frames. */
  groups: Map<number, LinkGroup>;
  /** The tags of the map, as a tree. */
  tagTree: TagTree;
  /** The conditions of the map's links, in the order of first use. */
  conditions: ConditionInfo[];
  /** The rules of the map that can be used, and the links that break them. */
  rules: Rule[];
  ruleReport: RuleReport;
  /** For every link that breaks a rule (by its place in the map's list): those rules. */
  brokenBy: Map<number, Rule[]>;
  /** The look of the arrows of link kinds that have a style. */
  linkStyles: Map<string, LinkStyle>;
  /** For every node that has running copies (`instanceOf`), the copies. */
  instances: Map<number, number[]>;
  /** For every node, the links that come into it and go out of it, for the outline. */
  crossing: { incoming: Int32Array; outgoing: Int32Array };
  /** For each node drawn as a symbol (a pseudo-state), its shape; null for every other node. */
  symbolShapes: Array<string | null>;
  /** The perspectives of the map, in the order of the menu. */
  perspectives: Perspective[];
  /** The processes of the map: the tags that links carry, in the order of the tag tree. */
  processes: ProcessInfo[];
  /** The arrow mode the map starts with (its `arrows` field, else "all"). */
  arrows: ArrowMode;
  /** The nodes that the minimap shows, with their places on the whole map. */
  minimap: MinimapNode[];
}

/** The minimap shows nodes down to this depth: 0 is the top level. */
const MINIMAP_DEPTH = 1;
/** The outline shows at most this many rows; a larger tree asks for the filter. */
const MAX_OUTLINE_ROWS = 2000;
/** Size of the minimap in pixels. Its shape follows the shape of the whole map. */
const MINIMAP_WIDTH_PX = 180;
const MINIMAP_MAX_HEIGHT_PX = 140;
/** The minimap appears when the map is this many times larger than the view. */
const MINIMAP_FROM_ZOOM = 1.25;
/** The frame of the view on the minimap is never smaller than this. */
const MINIMAP_MIN_FRAME_PX = 8;
const MINIMAP_FRAME_FILL_ALPHA = 0.18;
const MINIMAP_INNER_ALPHA = 0.7;

/** A camera move in progress. */
interface ActiveFlight {
  flight: Flight;
  target: Camera;
  startMs: number;
  /** Settles the promise returned to the caller of the method that started the flight. */
  done: () => void;
  /** True when the reader started it (double-click), so that `view-change` is fired at the end. */
  byReader: boolean;
}

const STATUS_TEXT: Readonly<Record<Exclude<MapStatus, "ready">, string>> = {
  empty: "No map data.",
  loading: "Loading map…",
  error: "This map could not be loaded.",
};

/** Longest payload text shown in the panel; the rest is cut off with a note. */
const MAX_PAYLOAD_CHARS = 4000;

/**
 * Turns a link's example payload into text for the panel. Text is shown as it is. Text that
 * is valid JSON, and any other value, is shown as indented JSON.
 */
export function formatPayload(payload: unknown): string {
  let text: string;
  if (typeof payload === "string") {
    try {
      text = JSON.stringify(JSON.parse(payload), null, 2);
    } catch {
      text = payload;
    }
  } else {
    try {
      text = JSON.stringify(payload, null, 2) ?? String(payload);
    } catch {
      text = String(payload); // a value that refers to itself
    }
  }
  return text.length > MAX_PAYLOAD_CHARS ? `${text.slice(0, MAX_PAYLOAD_CHARS)}\n… (cut)` : text;
}

/** For every node that has running copies (`instanceOf`), the copies, in the order of the map. */
function instancesOf(index: MapIndex): Map<number, number[]> {
  const copies = new Map<number, number[]>();
  index.nodes.forEach((node, ix) => {
    const original =
      typeof node.instanceOf === "string" ? index.ixById.get(node.instanceOf) : undefined;
    if (original === undefined || original === ix) return;
    const list = copies.get(original);
    if (list) list.push(ix);
    else copies.set(original, [ix]);
  });
  return copies;
}

/** Text symbols that stand for the kind marks in the legend. */
const MARK_SYMBOLS: Readonly<Record<MarkShape, string>> = {
  square: "■",
  circle: "●",
  diamond: "◆",
  triangle: "▲",
  bar: "▬",
  ring: "◎",
  person: "♟",
};

export { safeHref };

const STYLE = `
${themeCss()}
:host {
  display: block; position: relative; block-size: 480px; overflow: hidden;
  --gap: calc(var(--_space) * 2 / 3); --radius-inner: calc(var(--_radius) * 0.7);
  --text-small: calc(var(--_font-size) * 0.92); --text-tiny: calc(var(--_font-size) * 0.85);
  --text-large: calc(var(--_font-size) * 1.15);
}
.chrome {
  position: absolute; inset: 0; container-type: size; pointer-events: none;
  font: var(--_font-size)/1.4 var(--_font); color: var(--_text);
}
.chrome .frame {
  position: absolute; inset: var(--_space); display: grid; gap: var(--gap);
  grid-template-columns: minmax(0, 1fr) auto;
  grid-template-rows: auto minmax(0, 1fr) auto;
  grid-template-areas: "toolbar panel" "legend panel" "legend corner";
}
/* Narrow: one column. The panel and the map key share the free height. */
@container (max-width: 600px) {
  .chrome .frame {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto minmax(0, auto) minmax(0, 1fr) minmax(0, auto) auto;
    grid-template-areas: "toolbar" "panel" "." "legend" "corner";
  }
  .chrome [part="panel"] { inline-size: auto; justify-self: stretch; }
}
.chrome .corner {
  grid-area: corner; align-self: end; justify-self: end; display: flex; align-items: flex-end; gap: var(--gap);
}
.chrome .stack { display: flex; flex-direction: column; align-items: flex-end; gap: var(--gap); }
.chrome .stack.help-open [part="minimap"] { display: none; }
[part="toolbar"] {
  grid-area: toolbar; align-self: start; min-inline-size: 0;
  display: flex; flex-wrap: wrap; align-items: center; gap: var(--gap);
}
[part="search"], [part="perspectives"], [part="processes"], [part="reach"], [part="breadcrumbs"] ol, [part="breadcrumbs"] .crumb-menu,
[part="panel"], [part="legend"], [part="help"], [part="minimap"], [part="controls"] { pointer-events: auto; }
:host([hidden]) { display: none; }
canvas { position: absolute; inset: 0; inline-size: 100%; block-size: 100%; touch-action: none; cursor: grab; outline: none; }
canvas.over-node { cursor: pointer; }
[part="tree"], [part="announcer"] { ${VISUALLY_HIDDEN} }
[part="status"] {
  position: absolute; inset: 0; display: grid; place-items: center; padding: 16px;
  text-align: center; font: var(--text-large)/1.4 var(--_font); color: var(--_text-muted); pointer-events: none;
}
[part="status"][hidden], [part="controls"][hidden] { display: none; }
[part="controls"] {
  flex: none; display: flex; flex-direction: column;
  border: 1px solid var(--_border); border-radius: var(--_radius); overflow: hidden; background: var(--_surface);
  box-shadow: var(--_shadow);
}
[part="search"] { position: relative; flex: 0 1 260px; min-inline-size: 140px; }
[part="search"][hidden] { display: none; }
[part="perspectives"] { flex: 0 1 auto; min-inline-size: 0; max-inline-size: 100%; display: flex; align-items: center; gap: 4px; }
[part="perspectives"] select { min-inline-size: 0; }
[part="perspectives"] button {
  all: unset; box-sizing: border-box; flex: none; padding: 5px 9px; border: 1px solid var(--_border);
  border-radius: var(--_radius); background: var(--_surface); box-shadow: var(--_shadow); cursor: pointer;
}
[part="perspectives"] button:hover { background: var(--_hover); }
[part="perspectives"] button:disabled { opacity: 0.45; cursor: default; }
[part="perspectives"] button:focus-visible { outline: 2px solid var(--_focus); outline-offset: 1px; }
/* What the perspective in use shows: its place among the perspectives, and its description. */
[part="caption"] {
  flex: 0 1 auto; max-inline-size: min(100%, 560px); box-sizing: border-box; padding: 5px 10px; pointer-events: auto;
  border: 1px solid var(--_border); border-radius: var(--_radius); background: var(--_surface);
  box-shadow: var(--_shadow);
}
[part="caption"][hidden] { display: none; }
[part="caption"] .place { color: var(--_text-muted); margin-inline-end: 6px; }
:host([perspectives="none"]) [part="caption"] { display: none; }
[part="perspectives"][hidden] { display: none; }
:host([perspectives="none"]) [part="perspectives"] { display: none; }
[part="perspectives"] select {
  font: inherit; color: var(--_text); max-inline-size: 100%; box-sizing: border-box; padding: 5px 8px;
  border: 1px solid var(--_border); border-radius: var(--_radius); background: var(--_surface);
  box-shadow: var(--_shadow);
}
[part="perspectives"] select:focus-visible { outline: 2px solid var(--_focus); outline-offset: 1px; }
[part="processes"], [part="reach"] {
  flex: 0 1 auto; min-inline-size: 0; max-inline-size: 100%; box-sizing: border-box;
  display: flex; align-items: center; gap: 6px; padding: 3px 4px;
  border: 1px solid var(--_border); border-radius: var(--_radius); background: var(--_surface);
  box-shadow: var(--_shadow);
}
[part="processes"][hidden], [part="processes"] [hidden] { display: none; }
:host([processes="none"]) [part="processes"] { display: none; }
[part="processes"] select, [part="reach"] select {
  font: inherit; color: var(--_text); padding: 2px 4px; border: none; border-radius: var(--_radius);
  background: transparent;
}
[part="processes"] select:focus-visible, [part="reach"] select:focus-visible { outline: 2px solid var(--_focus); outline-offset: 1px; }
/* Many processes scroll sideways, so the toolbar keeps its height. */
[part="processes"] .list { display: flex; gap: 4px; min-inline-size: 0; overflow-x: auto; scrollbar-width: thin; }
[part="processes"] .list button {
  all: unset; box-sizing: border-box; flex: none; padding: 2px 8px; border: 1px solid var(--_border);
  border-radius: 999px; cursor: pointer; white-space: nowrap;
}
[part="processes"] .list button[aria-pressed="true"] { border-color: var(--_accent); background: var(--_accent-soft); }
[part="processes"] .list button:hover { background: var(--_hover); }
[part="processes"] .list button:focus-visible { outline: 2px solid var(--_focus); outline-offset: 1px; }
[part="processes"] .hint { color: var(--_text-muted); white-space: nowrap; padding-inline-end: 4px; }
/* The question about links: the item, the direction, the distance, the size of the answer. */
[part="reach"] { border-color: var(--_accent); }
[part="reach"][hidden], [part="reach"] [hidden] { display: none; }
[part="reach"] .what { min-inline-size: 0; padding-inline-start: 4px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
[part="reach"] .count { color: var(--_text-muted); white-space: nowrap; }
[part="reach"] button {
  all: unset; box-sizing: border-box; flex: none; padding: 2px 8px; border: 1px solid var(--_border);
  border-radius: 999px; cursor: pointer; white-space: nowrap;
}
[part="reach"] button:hover { background: var(--_hover); }
[part="reach"] button:focus-visible { outline: 2px solid var(--_focus); outline-offset: 1px; }
:host([search="none"]) [part="search"] { display: none; }
[part="search"] input {
  box-sizing: border-box; inline-size: 100%; padding: 6px 10px; border: 1px solid var(--_border);
  border-radius: var(--_radius); background: var(--_surface); color: inherit; font: inherit; box-shadow: var(--_shadow);
}
[part="search"] input:focus-visible { outline: 2px solid var(--_focus); outline-offset: 1px; }
[part="search"] ul {
  position: absolute; inset-block-start: calc(100% + 4px); inset-inline: 0; z-index: 5; min-inline-size: 220px;
  margin: 0; padding: 4px; list-style: none; border: 1px solid var(--_border); border-radius: var(--_radius);
  background: var(--_surface); box-shadow: var(--_shadow); max-block-size: min(320px, calc(100cqh - 80px)); overflow: auto;
}
[part="search"] ul[hidden] { display: none; }
[part="search"] li button {
  all: unset; display: block; inline-size: 100%; box-sizing: border-box; padding: 4px 8px; border-radius: var(--radius-inner);
  cursor: pointer; overflow-wrap: anywhere;
}
[part="search"] li button:hover, [part="search"] li button:focus-visible { background: var(--_hover); }
[part="search"] .where { color: var(--_text-faint); font-size: var(--text-tiny); }
[part="search"] .none { padding: 4px 8px; color: var(--_text-muted); }
[part="legend"] {
  grid-area: legend; align-self: end; justify-self: start; inline-size: 300px; max-inline-size: 100%; max-block-size: 100%;
  min-block-size: 0; overflow: auto;
  box-sizing: border-box; padding: 10px 12px; font-size: var(--text-small); line-height: 1.45;
  border: 1px solid var(--_border); border-radius: var(--_radius); background: var(--_surface); box-shadow: var(--_shadow);
}
[part="legend"][hidden] { display: none; }
[part="outline"] {
  grid-area: legend; align-self: stretch; justify-self: start; inline-size: 340px; max-inline-size: 100%;
  min-block-size: 0; display: flex; flex-direction: column; box-sizing: border-box;
  font-size: var(--text-small); line-height: 1.4; color: var(--_text);
  border: 1px solid var(--_border); border-radius: var(--_radius); background: var(--_surface); box-shadow: var(--_shadow);
  pointer-events: auto;
}
[part="outline"][hidden] { display: none; }
[part="outline"] .head {
  display: flex; align-items: center; gap: var(--gap); padding: 8px 8px 6px 12px; border-block-end: 1px solid var(--_border);
}
[part="outline"] h3 {
  margin: 0; font-size: var(--text-tiny); font-weight: 600; color: var(--_text-muted); letter-spacing: 0.04em; text-transform: uppercase;
}
[part="outline"] input {
  flex: 1; min-inline-size: 0; font: inherit; color: inherit; padding: 3px 8px;
  border: 1px solid var(--_border); border-radius: var(--radius-inner); background: var(--_surface);
}
[part="outline"] input:focus-visible { outline: 2px solid var(--_focus); outline-offset: 1px; }
[part="outline"] button.close {
  all: unset; cursor: pointer; padding: 0 6px; font-size: var(--text-large); color: var(--_text-muted); border-radius: var(--radius-inner);
}
[part="outline"] button.close:hover { background: var(--_hover); color: var(--_text); }
[part="outline"] button.close:focus-visible { outline: 2px solid var(--_focus); }
[part="outline"] .body { position: relative; flex: 1; min-block-size: 0; overflow: auto; padding: 4px 44px 6px 4px; }
[part="outline"] ul { margin: 0; padding: 0; list-style: none; }
[part="outline"] li.row { display: flex; align-items: center; gap: 2px; border-radius: var(--radius-inner); }
[part="outline"] li.row:hover { background: var(--_hover); }
[part="outline"] li.row.selected { background: var(--_accent-soft); }
[part="outline"] li.row.here .text { font-weight: 600; }
[part="outline"] button.fold {
  all: unset; flex: none; inline-size: 1.3em; text-align: center; color: var(--_text-faint); cursor: pointer;
}
[part="outline"] button.fold:disabled { cursor: default; }
[part="outline"] button.name {
  all: unset; flex: 1; min-inline-size: 0; display: flex; align-items: center; gap: 6px; padding: 2px 4px;
  cursor: pointer; border-radius: var(--radius-inner);
}
[part="outline"] button.name:focus-visible { outline: 2px solid var(--_focus); outline-offset: -2px; }
[part="outline"] .mark { font-size: 0.6em; }
[part="outline"] .text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
[part="outline"] .counts { flex: none; color: var(--_text-faint); font-size: var(--text-tiny); padding-inline-end: 4px; }
[part="outline"] svg.arcs { position: absolute; inset-block-start: 0; inset-inline-end: 0; pointer-events: none; overflow: visible; }
[part="outline"] svg .arc { fill: none; stroke: var(--_accent); stroke-width: 1.5; }
[part="outline"] svg .head { fill: var(--_accent); }
[part="outline"] svg .count { font: var(--text-tiny) var(--_font); fill: var(--_text-muted); dominant-baseline: middle; }
[part="outline"] .note { padding: 6px 12px; color: var(--_text-muted); }
[part="outline"] .note[hidden] { display: none; }
[part="breadcrumbs"] {
  position: relative; flex: 1 0 100%; min-inline-size: 0; font-size: var(--text-small); color: var(--_text-muted);
}
[part="breadcrumbs"][hidden] { display: none; }
:host([breadcrumbs="none"]) [part="breadcrumbs"] { display: none; }
[part="breadcrumbs"] ol {
  display: inline-flex; align-items: center; max-inline-size: 100%; box-sizing: border-box; margin: 0; padding: 3px 6px;
  list-style: none; overflow: hidden; border: 1px solid var(--_border); border-radius: var(--_radius);
  background: var(--_surface); box-shadow: var(--_shadow);
}
[part="breadcrumbs"] li { display: flex; align-items: center; min-inline-size: 0; }
[part="breadcrumbs"] button.separator { padding: 1px 4px; color: var(--_text-faint); font-weight: 600; }
[part="breadcrumbs"] button.separator[aria-expanded="true"] { background: var(--_hover); color: var(--_text); }
[part="breadcrumbs"] .crumb-menu {
  position: absolute; inset-block-start: calc(100% + 4px); display: flex; align-items: flex-start;
  overflow-x: auto; z-index: 4; color: var(--_text); max-inline-size: 100%;
  border: 1px solid var(--_border); border-radius: var(--_radius); background: var(--_surface); box-shadow: var(--_shadow);
}
[part="breadcrumbs"] .crumb-menu[hidden] { display: none; }
[part="breadcrumbs"] .column {
  flex: none; inline-size: 210px; max-block-size: var(--menu-height, 320px); overflow-y: auto;
  box-sizing: border-box; padding: 4px;
}
[part="breadcrumbs"] .column + .column { border-inline-start: 1px solid var(--_border); }
[part="breadcrumbs"] .row { display: flex; align-items: stretch; border-radius: var(--radius-inner); }
[part="breadcrumbs"] .row:hover, [part="breadcrumbs"] .row.open { background: var(--_hover); }
[part="breadcrumbs"] .row button.go {
  flex: 1; min-inline-size: 0; max-inline-size: none; display: flex; align-items: center; gap: 6px;
  padding: 3px 6px; font-weight: 400;
}
[part="breadcrumbs"] .row .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
[part="breadcrumbs"] .row .mark { font-size: 0.6em; }
[part="breadcrumbs"] .row button.more { flex: none; padding: 3px 8px; color: var(--_text-faint); font-weight: 600; }
[part="breadcrumbs"] .row button.more:hover { color: var(--_text); }
[part="breadcrumbs"] .column .note { padding: 3px 6px; color: var(--_text-muted); }
[part="breadcrumbs"] button {
  all: unset; cursor: pointer; padding: 1px 5px; border-radius: var(--radius-inner); max-inline-size: 180px;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
[part="breadcrumbs"] button:hover { background: var(--_hover); color: var(--_text); }
[part="breadcrumbs"] button:focus-visible { outline: 2px solid var(--_focus); outline-offset: -1px; }
[part="breadcrumbs"] button[aria-current] { color: var(--_text); font-weight: 600; }
[part="minimap"] {
  line-height: 0; cursor: pointer; touch-action: none;
  border: 1px solid var(--_border); border-radius: var(--_radius); overflow: hidden; background: var(--_surface);
  box-shadow: var(--_shadow);
}
[part="minimap"][hidden] { display: none; }
:host([minimap="none"]) [part="minimap"] { display: none; }
[part="minimap"] canvas { position: static; inline-size: auto; block-size: auto; cursor: pointer; }
[part="help"] {
  inline-size: min(340px, calc(100cqw - 2 * var(--_space) - 48px)); max-block-size: calc(100cqh - 2 * var(--_space) - 60px);
  overflow: auto; box-sizing: border-box; padding: 10px 12px; font-size: var(--text-small); line-height: 1.45;
  border: 1px solid var(--_border); border-radius: var(--_radius); background: var(--_surface); box-shadow: var(--_shadow);
}
[part="help"][hidden] { display: none; }
[part="help"] h3 { margin: 0 0 6px; font-size: var(--text-tiny); font-weight: 600; color: var(--_text-muted); letter-spacing: 0.04em; text-transform: uppercase; }
[part="help"] dl { display: grid; grid-template-columns: auto 1fr; gap: 4px 12px; margin: 0; align-items: baseline; }
[part="help"] dd { margin: 0; color: var(--_text-muted); }
[part="help"] kbd {
  font: var(--text-tiny)/1.4 var(--_font); padding: 1px 6px; border: 1px solid var(--_border); border-radius: var(--radius-inner);
  background: var(--_hover); white-space: nowrap;
}
[part="sequence"], [part="paths"], [part="matrix"] {
  position: absolute; inset: 0; display: flex; flex-direction: column;
  background: var(--_background); color: var(--_text); font: var(--text-small)/1.45 var(--_font);
}
[part="sequence"][hidden], [part="paths"][hidden], [part="matrix"][hidden] { display: none; }
:is([part="sequence"], [part="paths"], [part="matrix"]) .bar { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 8px 12px; border-block-end: 1px solid var(--_border); }
:is([part="sequence"], [part="paths"], [part="matrix"]) .bar h2 { flex: 1; min-inline-size: 120px; margin: 0; font-size: var(--text-large); font-weight: 600; }
:is([part="sequence"], [part="paths"], [part="matrix"]) .scroller { flex: 1; overflow: auto; }
:is([part="sequence"], [part="paths"], [part="matrix"]) svg { display: block; margin-inline: auto; }
${pathsCss('[part="paths"] svg', {
  accent: "var(--_accent)",
  font: "var(--_font)",
  small: "var(--text-base)",
})}
[part="paths"] svg .item { cursor: pointer; outline: none; }
[part="paths"] svg .item:hover .label { text-decoration: underline; }
[part="paths"] svg .item:focus-visible .hit { stroke: var(--_focus); stroke-width: 2; }
[part="paths"] svg .out { cursor: pointer; }
[part="paths"] svg .out:hover text, [part="paths"] svg .out:focus-visible text { fill: var(--_accent); fill-opacity: 1; }
[part="paths"] .hint, [part="matrix"] .hint { margin: 0; padding: 6px 12px 10px; color: var(--_text-muted); text-align: center; }
${matrixCss('[part="matrix"] svg', {
  accent: "var(--_accent)",
  warn: "var(--_status-warn)",
  font: "var(--_font)",
  small: "var(--text-base)",
})}
[part="matrix"] svg [role="button"] { cursor: pointer; outline: none; }
[part="matrix"] svg .name[role="button"]:hover { text-decoration: underline; }
[part="matrix"] svg .cell[role="button"]:hover .box { stroke: var(--_accent); stroke-width: 2; }
[part="matrix"] svg [role="button"]:focus-visible { outline: 2px solid var(--_focus); outline-offset: 1px; }
[part="panel"] button.action {
  all: unset; box-sizing: border-box; display: inline-block; margin-block: 4px; padding: 2px 10px;
  border: 1px solid var(--_border); border-radius: 999px; cursor: pointer; background: var(--_hover);
}
[part="panel"] button.action:hover { border-color: var(--_accent); }
[part="panel"] button.action[aria-pressed="true"] { border-color: var(--_accent); background: var(--_accent-soft); }
[part="panel"] button.action + button.action { margin-inline-start: 4px; }
[part="panel"] button.action:focus-visible { outline: 2px solid var(--_focus); outline-offset: 1px; }
${sequenceCss('[part="sequence"] svg', {
  surface: "var(--_surface)",
  border: "var(--_border)",
  accent: "var(--_accent)",
  font: "var(--_font)",
  small: "var(--text-small)",
  tiny: "var(--text-tiny)",
})}
[part="sequence"] svg .group-label { cursor: pointer; }
[part="sequence"] svg .group-label:hover { text-decoration: underline; }
[part="sequence"] svg text:focus-visible { outline: 2px solid var(--_focus); outline-offset: 2px; }
[part="sequence"] svg .step, [part="sequence"] svg .participant { cursor: pointer; }
[part="sequence"] svg .step:hover .arrow { stroke-width: 2.5; }
[part="sequence"] svg .participant:hover rect { stroke: var(--_accent); }
[part="sequence"] svg g:focus-visible { outline: 2px solid var(--_focus); outline-offset: 2px; }
:is([part="sequence"], [part="paths"], [part="matrix"]) button.chip {
  font: inherit; color: inherit; cursor: pointer; padding: 2px 8px; border-radius: 999px;
  border: 1px solid var(--_border); background: var(--_surface);
}
:is([part="sequence"], [part="paths"], [part="matrix"]) button.chip:disabled { opacity: 0.45; cursor: default; }
:is([part="sequence"], [part="paths"], [part="matrix"]) button.chip:focus-visible { outline: 2px solid var(--_focus); outline-offset: 1px; }
[part="panel"] dl.fields { display: grid; grid-template-columns: auto 1fr; gap: 2px 12px; margin: 6px 0; }
[part="panel"] dl.fields dd { margin: 0; opacity: 0.7; }
[part="panel"] .status, [part="panel"] .owner { margin-block: 2px; }
[part="panel"] .dot { margin-inline-end: 6px; }
[part="panel"] ul.bar { margin-block: 6px; }
[part="panel"] ul.bar li { padding: 1px 0; }
[part="legend"] h3 { margin: 8px 0 4px; font-size: var(--text-tiny); font-weight: 600; color: var(--_text-muted); letter-spacing: 0.04em; text-transform: uppercase; }
[part="legend"] h3:first-child { margin-block-start: 0; }
[part="legend"] .chips { display: flex; flex-wrap: wrap; gap: 4px; }
[part="legend"] button.chip {
  all: unset; box-sizing: border-box; padding: 2px 8px; border: 1px solid var(--_border); border-radius: 999px;
  cursor: pointer; background: var(--_hover);
}
[part="legend"] button.chip[aria-pressed="false"] { background: transparent; color: var(--_text-faint); text-decoration: line-through; }
[part="legend"] button.chip.tag[aria-pressed="false"] { text-decoration: none; color: inherit; }
[part="legend"] button.chip.tag[aria-pressed="true"] { border-color: var(--_accent); background: var(--_accent-soft); }
[part="legend"] button.chip:focus-visible { outline: 2px solid var(--_focus); outline-offset: 1px; }
[part="legend"] .tagrow { margin-block: 2px; }
[part="legend"] button.chip:disabled { opacity: 0.75; cursor: default; }
[part="legend"] ol.steps { margin: 0; padding-inline-start: 22px; }
[part="legend"] ol.steps li { margin-block: 3px; }
[part="legend"] ol.steps button { all: unset; display: block; cursor: pointer; }
[part="legend"] ol.steps .ends { display: block; opacity: 0.7; }
[part="legend"] ol.steps button:hover { text-decoration: underline; }
[part="legend"] ol.steps button:focus-visible { outline: 2px solid var(--_focus); outline-offset: 1px; }
[part="legend"] .count { color: var(--_text-faint); margin-inline-start: 4px; }
[part="legend"] .key { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 2px 10px; }
[part="legend"] .key span.mark { display: inline-block; inline-size: 1.2em; }
[part="legend"] .note { color: var(--_text-muted); margin-block-start: 6px; }
[part="tooltip"] {
  position: absolute; z-index: 2; max-inline-size: 280px; box-sizing: border-box; padding: 8px 10px;
  border: 1px solid var(--_border); border-radius: var(--_radius); background: var(--_surface); color: var(--_text);
  font: var(--text-small)/1.4 var(--_font); pointer-events: none; overflow-wrap: anywhere; box-shadow: var(--_shadow);
}
[part="tooltip"][hidden] { display: none; }
:host([tooltip="none"]) [part="tooltip"] { display: none; }
[part="tooltip"] .kind { color: var(--_text-muted); font-size: var(--text-tiny); letter-spacing: 0.04em; text-transform: uppercase; }
[part="tooltip"] .name { font-weight: 600; font-size: var(--_font-size); }
[part="tooltip"] .note { color: var(--_text-muted); }
[part="panel"] {
  grid-area: panel; align-self: start; justify-self: end; inline-size: 320px; max-inline-size: 100%;
  max-block-size: 100%; min-block-size: 0; overflow: auto; box-sizing: border-box; padding: 12px 14px; line-height: 1.45;
  border: 1px solid var(--_border); border-radius: var(--_radius); background: var(--_surface); box-shadow: var(--_shadow);
}
[part="panel"][hidden] { display: none; }
:host([panel="none"]) [part="panel"] { display: none; }
[part="panel"] h2 { margin: 0; font-size: var(--text-large); font-weight: 600; overflow-wrap: anywhere; }
[part="panel"] .kind { color: var(--_text-muted); font-size: var(--text-small); margin-block-end: 6px; }
[part="panel"] p { margin: 6px 0; overflow-wrap: anywhere; }
[part="panel"] pre { margin: 6px 0; white-space: pre-wrap; overflow-wrap: anywhere; font: inherit; color: var(--_text-muted); }
[part="panel"] pre.code {
  font: var(--text-small)/1.4 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; white-space: pre; overflow-x: auto;
  padding: 6px 8px; border-radius: var(--radius-inner); background: var(--_hover); color: var(--_text);
}
[part="panel"] a { color: var(--_accent); overflow-wrap: anywhere; }
[part="panel"] h3 { margin: 10px 0 4px; font-size: var(--text-small); font-weight: 600; color: var(--_text-muted); }
[part="panel"] ul { margin: 0; padding: 0; list-style: none; }
[part="panel"] li button {
  all: unset; display: block; inline-size: 100%; box-sizing: border-box; padding: 3px 6px; border-radius: var(--radius-inner);
  cursor: pointer; overflow-wrap: anywhere;
}
[part="panel"] li button:hover { background: var(--_hover); }
[part="panel"] li button:focus-visible { outline: 2px solid var(--_focus); }
[part="panel"] .note { color: var(--_text-muted); font-size: var(--text-small); }
[part="panel"] .broken { margin-block: 2px; padding-inline-start: 6px; border-inline-start: 3px solid var(--_status-error); }
[part="legend"] .chip.broken .count { color: var(--_status-error); font-weight: 600; }
[part="controls"] button {
  all: unset; box-sizing: border-box; inline-size: 32px; block-size: 32px; display: grid; place-items: center;
  font: 16px/1 var(--_font); color: var(--_text); cursor: pointer;
}
[part="controls"] button + button { border-block-start: 1px solid var(--_border); }
[part="controls"] button:hover { background: var(--_hover); }
[part="controls"] button:focus-visible { outline: 2px solid var(--_focus); outline-offset: -2px; }
:host([controls="none"]) [part="controls"] { display: none; }
`;

/**
 * Outside a browser (for example during server-side rendering) there is no HTMLElement.
 * Falling back to an empty class lets this module be imported there without an error.
 */
const BaseElement: typeof HTMLElement =
  globalThis.HTMLElement ?? (class {} as unknown as typeof HTMLElement);

/** The rules of a map that can be used, what breaks them, and the rules per broken link. */
function rulesOf(
  map: CompiledMap,
  index: MapIndex,
): { rules: Rule[]; ruleReport: RuleReport; brokenBy: Map<number, Rule[]> } {
  const { rules } = readRules(map.rules, (id) => index.ixById.has(id));
  const ruleReport = checkRules(map.nodes, map.links ?? [], rules);
  const brokenBy = new Map<number, Rule[]>();
  rules.forEach((rule, position) => {
    for (const linkIndex of ruleReport.broken[position]!) {
      const list = brokenBy.get(linkIndex);
      if (list) list.push(rule);
      else brokenBy.set(linkIndex, [rule]);
    }
  });
  return { rules, ruleReport, brokenBy };
}

/**
 * A zoomable map of nested cards.
 *
 * @example
 *   <pplot-map src="map.json"></pplot-map>
 *
 * @example
 *   const map = document.querySelector("pplot-map");
 *   map.data = { version: 1, nodes: [{ id: "a" }, { id: "a/b", parentId: "a" }] };
 *   map.addEventListener("node-select", (event) => console.log(event.detail.id));
 *
 * Attributes: `src` (URL of a map), `no-animation` (camera moves are instant),
 * `controls="none"` (hides the on-screen buttons), `panel="none"` (hides the detail panel),
 * `tooltip="none"` (hides the hover tooltip), `search="none"` (hides the search box), `link-style="curved"` (bowed arrows instead of
 * right-angle ones).
 *
 * Keyboard: Tab moves the focus onto the map. The arrow keys move a cursor through the
 * items (Down and Up along a level, Right into a container, Left out of it), Enter selects,
 * Escape clears the selection or, with nothing selected, goes up one level, 0 shows the
 * whole map, plus and minus zoom, and "/" moves to the search box.
 *
 * Events (all bubble and cross shadow boundaries): `data-error`, `node-select`,
 * `link-select`, `node-hover`, `view-change`, `filter-change`. They report what the reader did; calling a method or setting
 * a property does not fire `node-select` or `view-change`.
 */
export class PplotMapElement extends BaseElement {
  /** The attributes whose changes the browser reports to `attributeChangedCallback`. */
  static observedAttributes = ["src", "link-style", "perspective", "theme", "style", "class"];

  // `#name` fields are private to this class.
  #canvas: HTMLCanvasElement;
  #statusElement: HTMLElement;
  #controls: HTMLElement;
  #panel: HTMLElement;
  #tooltip: HTMLElement;
  #legend: HTMLElement;
  /** The sequence view: it covers the map while a scenario is shown as a sequence. */
  #sequenceBox: HTMLElement;
  /** The overlay of the paths view: the lanes of one container as columns of names. */
  #pathsBox: HTMLElement;
  /** The container that the paths view shows, or null while it is closed. */
  #pathsNode: number | null = null;
  /** The item of the paths view whose paths are kept shown, as a node, or null. */
  #pathsPinned: number | null = null;
  /** The overlay of the matrix view: the links between the children of one container. */
  #matrixBox: HTMLElement;
  /** The container that the matrix view shows, or null while it is closed. */
  #matrixNode: number | null = null;
  /** The level of the participants chosen by the reader. Null: the overview level. */
  #sequenceDepth: number | null = null;
  #search: HTMLElement;
  /** The list of keys. It opens with "?". */
  #help: HTMLElement;
  /** The outline of the whole map. It opens with "O". */
  #outline: OutlineView;
  /** The unfolded rows of the outline, by node index. */
  #outlineOpen = new Set<number>();
  /** The text of the outline's filter. */
  #outlineFilter = "";
  /** The row of the outline whose links are drawn as arcs. */
  #outlineFocus: number | null = null;
  /**
   * The column above the buttons that holds the list of keys and the minimap. While the
   * list is open the minimap is hidden: they share the place.
   */
  #stack!: HTMLElement;
  /** The breadcrumb line: the path from the top of the map to the item in the centre. */
  #crumbs: HTMLElement;
  /** The list of crumbs inside the breadcrumb line, and the menu that a separator opens. */
  #crumbList: HTMLOListElement;
  #crumbMenu: CrumbMenu;
  /** The crumb that has the keyboard focus, as the text of its node index, or null. */
  #focusedCrumb: string | null = null;
  /** The path that the breadcrumb line shows now, as node indexes. */
  #crumbPath: number[] = [];
  /** The item in the centre of the view, where the breadcrumb path ends. Null: none. */
  #centreNode: number | null = null;
  /** The minimap. It is shown while the view shows only a part of the map. */
  #minimapBox: HTMLElement;
  #minimapCanvas: HTMLCanvasElement;
  /** The menu of perspectives. It is shown only for a map that has perspectives. */
  #perspectiveBox: HTMLElement;
  #perspectiveMenu: HTMLSelectElement;
  /** The buttons that go to the perspective before and after the one in use. */
  #perspectiveSteps: [HTMLButtonElement, HTMLButtonElement];
  /** The description of the perspective in use, in the toolbar. */
  #caption: HTMLElement;
  /** The id of the perspective in use, or null. */
  #perspective: string | null = null;
  /** The node the view starts on: the focus of the start perspective, or the whole map. */
  #startNode: number = ROOT;
  #searchInput: HTMLInputElement;
  #searchResults: HTMLElement;
  /** Link kinds that are switched off. "" stands for links without a kind. */
  #hiddenKinds = new Set<string>();
  /** The same filter as one flag per kind, in the form the link grouping reads. */
  #hiddenKindFlags: Uint8Array | undefined;
  /** The tags in focus. */
  #tags = new Set<string>();
  /** The conditions in focus. */
  #conditions = new Set<string>();
  /** The rules in focus, by id. Only rules that some link breaks can be in focus. */
  #rules = new Set<string>();
  /** What the tags and the conditions in focus mark in the map. Null while none is in focus. */
  #tagMarks: { nodes: number[]; links: LinkMarks | null } | null = null;
  /** Which arrows are drawn. */
  #arrows: ArrowMode = "all";
  /** The menu of arrow modes and the buttons of the processes, in the toolbar. */
  #processBar: ProcessBar;
  /** The bar of the question about links (see `core/reach.ts`), in the toolbar. */
  #reachBar: ReachBar;
  /** The question about links that is in force, or null. */
  #reach: ReachQuery | null = null;
  /**
   * The answer to the question, in the form of the marks: the nodes and the links that stay
   * bright. A new object after every change, like the marks of the tags.
   */
  #reachShown: { answer: ReachAnswer; nodes: number[]; links: LinkMarks } | null = null;
  /** The node from which the reader is choosing the other end of a path, or null. */
  #pathFrom: number | null = null;
  /** The button of the panel that asks what the selected node reaches, while it is shown. */
  #reachButton: HTMLButtonElement | null = null;
  /**
   * The links that the arrow mode lets through (see `drawnLinks`), and what it was worked
   * out for. It changes only with the mode, the marks and the selection, not every frame.
   */
  #drawn: {
    mode: ArrowMode;
    marks: LinkMarks | null;
    selected: number | null;
    links: Uint8Array | null;
  } | null = null;
  #context: Ctx2D | null = null;

  #status: MapStatus = "empty";
  #map: CompiledMap | null = null;
  #scene: Scene | null = null;
  #camera: Camera = initialCamera();
  #viewport: Viewport = { width: 0, height: 0 };
  #dpr = 1;
  #theme: Theme = LIGHT_THEME;
  /** Settings given by the host page. They win over the settings of the map. */
  #hostConfig: ConfigOverrides | null = null;
  /** The settings in force: the defaults, changed by the map, then by the host page. */
  #config: Readonly<PplotConfig> = DEFAULT_CONFIG;
  #caches = createRenderCaches();

  /** The hidden tree that screen readers read and that receives the keyboard focus. */
  #mirror = new TreeMirror();
  /** The node under the keyboard cursor, or null. It is not the selection. */
  #cursor: number | null = null;
  /** True while the keyboard focus is inside the tree; the focus ring is drawn only then. */
  #keyboardActive = false;
  #selected: number | null = null;
  /** The selected arrow, as the pair of stand-ins it joined when it was chosen. */
  #selectedLink: { from: number; to: number } | null = null;
  /** Key of the arrow under the pointer, or null. */
  #hoveredArrow: number | null = null;
  /** The shapes of the arrows of the last frame, for hit testing. */
  #arrowShapes: ArrowShape[] = [];
  /** The labels of off-screen arrow ends of the last frame, for hit testing. */
  #edgeLabels: EdgeLabel[] = [];
  /** The parts of arrows that lie behind cards in the current frame, drawn over the cards. */
  #hiddenParts: HiddenPart[] = [];
  #hovered: number | null = null;
  #flight: ActiveFlight | null = null;
  /** A view to restore as soon as the element has data and a size. */
  #pendingView: ViewState | null = null;
  /** True when the map must be fitted as soon as the element has a size. */
  #fitPending = false;
  /** True when the reader moved the view since the last frame; `view-change` is then fired once. */
  #movedByReader = false;
  /** Handle of the scheduled animation frame, or 0 when none is scheduled. */
  #frameHandle = 0;
  /** Functions that undo what `connectedCallback` set up. */
  #disposers: Array<() => void> = [];
  /** Cancels the running `src` request. */
  #loadAbort: AbortController | null = null;
  /** URL of the load that was started last, to notice a changed `src` on reconnection. */
  #loadedSrc: string | null = null;
  /** The last size that was not empty, to keep the view centred across hide and show. */
  #lastSize: Viewport | null = null;
  /** Counts loads, so that a late response of an older load can be recognised and ignored. */
  #loadToken = 0;

  constructor() {
    super();
    const root = this.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = STYLE;
    this.#canvas = document.createElement("canvas");
    // The canvas can hold the focus (but is no stop of the Tab key), so that hotkeys work
    // after the reader has clicked on the map.
    this.#canvas.tabIndex = -1;
    this.#canvas.addEventListener("pointerdown", () => {
      this.#canvas.focus({ preventScroll: true });
    });
    this.#crumbs = document.createElement("nav");
    this.#crumbs.setAttribute("part", "breadcrumbs");
    this.#crumbs.setAttribute("aria-label", "Where the view is");
    this.#crumbs.hidden = true;
    this.#crumbList = document.createElement("ol");
    this.#crumbMenu = new CrumbMenu({
      childrenOf: (node) =>
        node === ROOT
          ? (this.#scene?.index.topLevel ?? [])
          : (this.#scene?.index.children[node] ?? []),
      labelOf: (node) => {
        const data = this.#scene?.index.nodes[node];
        return data ? labelOf(data) : "";
      },
      colorOf: (node) => {
        const scene = this.#scene;
        const data = scene?.index.nodes[node];
        if (!scene || !data) return this.#theme.tones.gray;
        const isContainer = scene.index.children[node]!.length > 0;
        return this.#theme.tones[kindOf(scene.kinds, data, isContainer).tone];
      },
      choose: (node) => {
        this.#closeCrumbMenu();
        void this.#flyToNode(node, true);
      },
      dismissed: () => {
        // Back to the separator that opened the menu.
        const opener = this.#crumbList.querySelector<HTMLElement>(
          '.separator[aria-expanded="true"]',
        );
        this.#closeCrumbMenu();
        opener?.focus();
      },
    });
    this.#crumbs.append(this.#crumbList, this.#crumbMenu.element);
    // A press anywhere outside the breadcrumb line closes its menu.
    root.addEventListener("pointerdown", (event) => {
      const target = event.composedPath()[0];
      if (target instanceof Node && this.#crumbs.contains(target)) return;
      if (this.#crumbMenu.parent !== null) this.#closeCrumbMenu();
    });
    this.#crumbs.addEventListener("focusin", (event) => {
      this.#focusedCrumb = (event.target as HTMLElement).dataset?.crumb ?? null;
    });
    this.#crumbs.addEventListener("focusout", () => {
      this.#focusedCrumb = null;
    });
    this.#minimapBox = document.createElement("div");
    this.#minimapBox.setAttribute("part", "minimap");
    // The minimap is a pointer shortcut. Keyboard and screen-reader users move with the
    // keys and the breadcrumb line, so it is hidden from assistive technology.
    this.#minimapBox.setAttribute("aria-hidden", "true");
    this.#minimapBox.hidden = true;
    this.#minimapCanvas = document.createElement("canvas");
    this.#minimapBox.append(this.#minimapCanvas);
    const onMinimap = (event: PointerEvent) => {
      // A press, or a move with the button held down, brings that place into view.
      if (event.type === "pointermove" && event.buttons === 0) return;
      event.preventDefault();
      this.#showMinimapPoint(event.clientX, event.clientY);
    };
    this.#minimapBox.addEventListener("pointerdown", (event) => {
      this.#minimapBox.setPointerCapture?.(event.pointerId);
      onMinimap(event);
    });
    this.#minimapBox.addEventListener("pointermove", onMinimap);
    this.#outline = new OutlineView({
      toggle: (node) => {
        if (this.#outlineOpen.has(node)) this.#outlineOpen.delete(node);
        else this.#outlineOpen.add(node);
        this.#renderOutline();
      },
      choose: (node) => this.#chooseFromOutline(node),
      filter: (text) => {
        this.#outlineFilter = text;
        this.#renderOutline();
      },
      close: () => this.hideOutline(),
    });
    this.#help = document.createElement("div");
    this.#help.setAttribute("part", "help");
    this.#help.setAttribute("role", "group");
    this.#help.setAttribute("aria-label", "Keys of the map");
    this.#help.hidden = true;
    root.addEventListener("keydown", (event) => this.#onHotkey(event as KeyboardEvent));
    this.#statusElement = document.createElement("div");
    this.#statusElement.setAttribute("part", "status");
    this.#statusElement.setAttribute("role", "status");
    this.#controls = this.#buildControls();
    this.#panel = document.createElement("aside");
    this.#panel.setAttribute("part", "panel");
    this.#panel.setAttribute("aria-label", "Details of the selected item");
    this.#panel.hidden = true;
    this.#tooltip = document.createElement("div");
    this.#tooltip.setAttribute("part", "tooltip");
    // The tooltip is for the pointer only. Keyboard and screen-reader users get the same
    // facts from the tree and the detail panel, so it is hidden from assistive technology.
    this.#tooltip.setAttribute("aria-hidden", "true");
    this.#tooltip.hidden = true;
    this.#legend = document.createElement("div");
    this.#legend.setAttribute("part", "legend");
    this.#legend.setAttribute("role", "group");
    this.#legend.setAttribute("aria-label", "Map key and filters");
    this.#legend.hidden = true;
    this.#sequenceBox = document.createElement("div");
    this.#sequenceBox.setAttribute("part", "sequence");
    this.#sequenceBox.setAttribute("role", "region");
    this.#sequenceBox.setAttribute("aria-label", "Scenario as a sequence");
    this.#sequenceBox.hidden = true;
    this.#sequenceBox.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      this.#closeSequenceByReader();
    });
    this.#pathsBox = document.createElement("div");
    this.#pathsBox.setAttribute("part", "paths");
    this.#pathsBox.setAttribute("role", "region");
    this.#pathsBox.setAttribute("aria-label", "Lanes as paths");
    this.#pathsBox.hidden = true;
    this.#pathsBox.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      this.#closePathsByReader();
    });
    this.#matrixBox = document.createElement("div");
    this.#matrixBox.setAttribute("part", "matrix");
    this.#matrixBox.setAttribute("role", "region");
    this.#matrixBox.setAttribute("aria-label", "Links as a matrix");
    this.#matrixBox.hidden = true;
    this.#matrixBox.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      this.#closeMatrixByReader();
    });
    this.#search = document.createElement("div");
    this.#search.setAttribute("part", "search");
    this.#search.setAttribute("role", "search");
    this.#search.hidden = true;
    this.#searchInput = document.createElement("input");
    this.#searchInput.type = "search";
    this.#searchInput.placeholder = "Search items";
    this.#searchInput.setAttribute("aria-label", "Search items on the map");
    this.#searchInput.title = SEARCH_HELP;
    this.#searchInput.autocomplete = "off";
    this.#searchResults = document.createElement("ul");
    this.#searchResults.hidden = true;
    this.#search.append(this.#searchInput, this.#searchResults);
    this.#perspectiveBox = document.createElement("div");
    this.#perspectiveBox.setAttribute("part", "perspectives");
    this.#perspectiveBox.hidden = true;
    this.#perspectiveMenu = document.createElement("select");
    this.#perspectiveMenu.setAttribute(
      "aria-label",
      "Perspective: a prepared way to look at the map",
    );
    this.#perspectiveMenu.addEventListener("change", () => this.#choosePerspective());
    const stepButton = (text: string, label: string, direction: 1 | -1) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = text;
      button.setAttribute("aria-label", label);
      button.title = `${label} (key ${direction > 0 ? "." : ","})`;
      button.addEventListener("click", () => this.#stepPerspective(direction));
      return button;
    };
    this.#perspectiveSteps = [
      stepButton("‹", "Previous perspective", -1),
      stepButton("›", "Next perspective", 1),
    ];
    this.#perspectiveBox.append(
      this.#perspectiveSteps[0],
      this.#perspectiveMenu,
      this.#perspectiveSteps[1],
    );
    this.#caption = document.createElement("div");
    this.#caption.setAttribute("part", "caption");
    this.#caption.hidden = true;
    this.#processBar = new ProcessBar({
      setMode: (mode) => this.#setArrowsByReader(mode),
      choose: (tag, adding) => this.#chooseProcess(tag, adding),
    });
    this.#reachBar = new ReachBar({
      setDirection: (direction) => this.#changeReachByReader({ direction }),
      setDepth: (depth) => this.#changeReachByReader({ depth }),
      close: () => this.#closeReachByReader(),
    });
    this.#searchInput.addEventListener("input", () => this.#renderSearch());
    this.#searchInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        // Enter takes the first result.
        this.#searchResults.querySelector("button")?.click();
      } else if (event.key === "Escape") {
        this.#searchInput.value = "";
        this.#renderSearch();
      }
    });
    // The tree comes first, so that the Tab key reaches the map before its buttons.
    root.append(
      style,
      this.#mirror.tree,
      this.#canvas,
      this.#statusElement,
      this.#buildChrome(),
      this.#sequenceBox,
      this.#pathsBox,
      this.#matrixBox,
      this.#tooltip,
      this.#mirror.live,
    );
    this.#mirror.tree.addEventListener("keydown", (event) => this.#onKey(event));
    this.#mirror.tree.addEventListener("focusin", () => this.#onTreeFocus());
    this.#mirror.tree.addEventListener("focusout", (event) => {
      // Focus that moves between items of the tree stays "inside".
      if (this.#mirror.tree.contains(event.relatedTarget as Node | null)) return;
      this.#keyboardActive = false;
      this.#schedule();
    });
    this.#showStatus();
  }

  // ---- Public API ---------------------------------------------------------

  /** The map currently shown, whether it was assigned or loaded from `src`. Null when there is none. */
  get data(): CompiledMap | null {
    return this.#map;
  }

  /** Shows a map. The value is validated first; an unusable map fires `data-error`. */
  set data(value: CompiledMap | null) {
    this.#cancelLoad();
    this.#applyData(value);
  }

  /**
   * Settings that the host page changes, for example `{ arrows: { maxQuiet: 80 } }`. They
   * win over the settings in the map. Anything left out keeps the map's value or the default.
   * Setting this while a map is shown redraws it with the same view.
   */
  get config(): ConfigOverrides | null {
    return this.#hostConfig;
  }

  set config(value: ConfigOverrides | null) {
    this.#hostConfig = value ?? null;
    if (!this.#map) {
      this.#config = resolveConfig(this.#hostConfig).config;
      return;
    }
    // The layout may change, so the map is built again. The reader keeps the same view.
    const view = this.getViewState();
    if (view) this.#pendingView = view;
    this.#applyData(this.#map);
  }

  /** All settings in force, after the map's and the host page's changes. */
  getConfig(): Readonly<PplotConfig> {
    return this.#config;
  }

  /** URL of a compiled map to load. Mirrors the `src` attribute. */
  get src(): string | null {
    return this.getAttribute("src");
  }

  set src(value: string | null) {
    if (value === null || value === undefined) this.removeAttribute("src");
    else this.setAttribute("src", String(value));
  }

  get status(): MapStatus {
    return this.#status;
  }

  /** Id of the selected node, or null. */
  get selected(): NodeId | null {
    return this.#idOf(this.#selected);
  }

  /** Shows the whole map. Resolves when the view has been set. */
  fit(): Promise<void> {
    this.#endFlight();
    this.#fit();
    return Promise.resolve();
  }

  /** Zooms about the centre of the view. A factor above 1 zooms in. */
  zoomBy(factor: number): Promise<void> {
    this.#endFlight();
    this.#zoom(this.#viewport.width / 2, this.#viewport.height / 2, factor);
    return Promise.resolve();
  }

  /**
   * Flies to a node so that it fills the view. Resolves when the move has ended or was
   * interrupted. An unknown id changes nothing.
   */
  flyTo(id: NodeId): Promise<void> {
    const ix = this.#scene?.index.ixById.get(id);
    if (ix === undefined) return Promise.resolve();
    return this.#flyToNode(ix, false);
  }

  /** Flies one level up: to the container around the place the reader is in. */
  up(): Promise<void> {
    return this.#up(false);
  }

  /** Selects a node (or nothing, with null). Does not move the view and fires no event. */
  select(id: NodeId | null): void {
    const ix = id === null ? null : (this.#scene?.index.ixById.get(id) ?? null);
    this.#setSelected(ix);
  }

  /**
   * Finds items by text: ids of the nodes whose label or id contains it, best matches first.
   * @example for (const id of map.find("order")) console.log(id);
   */
  find(text: string, limit?: number): NodeId[] {
    const scene = this.#scene;
    if (!scene || typeof text !== "string") return [];
    return findNodes(scene.index, text, limit).map((ix) => scene.index.nodes[ix]!.id);
  }

  /**
   * Reads the colours again: the look (`theme` attribute, or the system's choice) and the
   * `--pplot-*` custom properties that the page set on the element. The element does this
   * by itself when it is connected, when the system switches between light and dark, and
   * when its `theme`, `style` or `class` attribute changes. Call it after changing the
   * variables in any other way, for example in a stylesheet.
   */
  refreshTheme(): void {
    const wanted = this.getAttribute("theme");
    const systemDark = globalThis.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
    const mode: ThemeMode =
      wanted === "dark" || (wanted !== "light" && systemDark) ? "dark" : "light";
    // Custom properties are inherited, so a value set on any ancestor is found here too.
    const computed = this.isConnected ? globalThis.getComputedStyle?.(this) : undefined;
    this.#theme = readTheme(mode, (property) => computed?.getPropertyValue(property) ?? "");
    // The map key and the sequence carry kind colours of their own: build them again.
    if (!this.#legend.hidden) this.#renderLegend();
    if (this.sequenceOpen) this.#renderSequence();
    if (this.#pathsNode !== null) this.#renderPaths(this.#pathsNode);
    if (this.#matrixNode !== null) this.#renderMatrix(this.#matrixNode);
    this.#schedule();
  }

  /** The colours and the font in force, after the look and the page's variables. */
  getTheme(): Theme {
    return this.#theme;
  }

  /** The perspectives of the map, in the order of the menu. */
  get perspectives(): Array<{ id: string; label: string; description: string }> {
    return (this.#scene?.perspectives ?? []).map(({ id, label, description }) => ({
      id,
      label,
      description,
    }));
  }

  /** The id of the perspective in use, or null. It is null again after a filter is changed by hand. */
  get perspective(): string | null {
    return this.#perspective;
  }

  /**
   * Switches to a perspective of the map: sets its tags and link kinds, opens or closes the
   * sequence, and flies to its start. Resolves to false, and changes nothing, when the map
   * has no perspective with this id. Fires no event.
   * @example await map.showPerspective("checkout");
   */
  async showPerspective(id: string): Promise<boolean> {
    const perspective = this.#perspectiveById(id);
    if (!perspective) return false;
    this.#usePerspective(perspective);
    this.#setSelected(null);
    await this.#flyToNode(this.#startNode, false);
    return true;
  }

  /** True while the outline of the whole map is open. */
  get outlineOpen(): boolean {
    return !this.#outline.element.hidden;
  }

  /**
   * Opens the outline: the whole tree as a list that folds and unfolds, with the links of
   * the chosen row as arcs. The path to the place of the view and to the selection is
   * unfolded. It takes the place of the map key. Fires no event.
   */
  showOutline(): void {
    if (!this.#scene) return;
    this.#legend.hidden = true;
    this.#outline.element.hidden = false;
    this.#unfoldTo(this.#centreNode);
    this.#unfoldTo(this.#selected);
    if (this.#outlineFocus === null) this.#outlineFocus = this.#selected;
    this.#renderOutline();
  }

  /** Closes the outline. */
  hideOutline(): void {
    this.#outline.element.hidden = true;
  }

  /** True while the scenario in focus is shown as a sequence. */
  get sequenceOpen(): boolean {
    return !this.#sequenceBox.hidden;
  }

  /**
   * Shows the scenario in focus as a sequence: participants from the left to the right,
   * time from the top to the bottom. The tags in focus must mark links with step numbers
   * (see `setFilters`). Returns false, and shows nothing, when they do not.
   * @example map.setFilters({ tags: ["scenario/checkout"] }); map.showSequence();
   */
  showSequence(): boolean {
    return this.#renderSequence();
  }

  /**
   * The sequence of the scenario in focus as an SVG file: the same picture as the sequence
   * view, at the same level, with the colours of the theme in force written into it. Null
   * when the tags in focus mark no links with step numbers. The sequence need not be open.
   * @example const svg = map.exportSequence(); if (svg) save("checkout.svg", svg);
   */
  exportSequence(): string | null {
    if (!this.#map) return null;
    return sequenceSvg(this.#map, {
      tags: this.#tags,
      depth: this.#sequenceDepth,
      theme: this.#theme,
      settings: this.#config.sequence,
    });
  }

  /** Goes back from the sequence to the map. */
  hideSequence(): void {
    this.#sequenceBox.hidden = true;
    this.#sequenceBox.replaceChildren();
  }

  /** True while the lanes of a container are shown as paths. */
  get pathsOpen(): boolean {
    return !this.#pathsBox.hidden;
  }

  /**
   * Shows the lanes of a container as paths: one column of names per lane, with lines from
   * each name to what it leads to. Pointing at a name shows the paths through it.
   *
   * @param id A container with at least two lanes, or a node inside one. Without it: the
   *   selected node, else the item in the centre of the view.
   * @returns False, and nothing is shown, when there is no such container.
   * @example map.showPaths("pipeline");
   */
  showPaths(id?: NodeId): boolean {
    const scene = this.#scene;
    if (!scene) return false;
    const start =
      id === undefined ? (this.#selected ?? this.#centreNode) : scene.index.ixById.get(id);
    const container =
      start === null || start === undefined ? null : pathsContainerOf(scene.index, start);
    if (container === null) return false;
    return this.#renderPaths(container);
  }

  /**
   * The paths view as an SVG file, with the colours of the theme in force written into it.
   * Null while the view is closed.
   */
  exportPaths(): string | null {
    const node = this.#idOf(this.#pathsNode);
    if (!this.#map || node === null) return null;
    return pathsSvg(this.#map, {
      node,
      pinned: this.#idOf(this.#pathsPinned),
      theme: this.#theme,
    });
  }

  /** Goes back from the paths view to the map. */
  hidePaths(): void {
    this.#pathsBox.hidden = true;
    this.#pathsBox.replaceChildren();
    this.#pathsNode = null;
    this.#pathsPinned = null;
  }

  /** True while the links inside a container are shown as a matrix. */
  get matrixOpen(): boolean {
    return !this.#matrixBox.hidden;
  }

  /**
   * Shows the links between the children of a container as a matrix: the children as rows
   * and columns, and the number of links in each square. Without an id: the container of
   * the selected item, else of the item in the centre of the view; the nearest container
   * whose children are linked with each other is used. Fires no event.
   *
   * @returns False when there is no such container.
   */
  showMatrix(id?: NodeId): boolean {
    const scene = this.#scene;
    if (!scene) return false;
    const start =
      id === undefined ? (this.#selected ?? this.#centreNode) : scene.index.ixById.get(id);
    const container =
      start === null || start === undefined
        ? null
        : matrixContainerOf(scene.index, scene.links, start);
    if (container === null) return false;
    return this.#renderMatrix(container);
  }

  /** The matrix that is shown as SVG text, with its colours, or null while none is shown. */
  exportMatrix(): string | null {
    const node = this.#idOf(this.#matrixNode);
    if (!this.#map || node === null) return null;
    return matrixSvg(this.#map, { node, theme: this.#theme });
  }

  /** Goes back from the matrix to the map. */
  hideMatrix(): void {
    this.#matrixBox.hidden = true;
    this.#matrixBox.replaceChildren();
    this.#matrixNode = null;
  }

  /**
   * The question about links that is shown, or null: what a node reaches (the node, what
   * it leads to and what leads to it), or with `to` the path between two nodes.
   */
  get reach(): ReachDef | null {
    const query = this.#reach;
    const node = query ? this.#idOf(query.node) : null;
    if (!query || node === null) return null;
    if (query.to !== null) return { node, to: this.#idOf(query.to)! };
    return {
      node,
      ...(query.direction !== "both" ? { direction: query.direction } : {}),
      ...(query.depth > 0 ? { depth: query.depth } : {}),
    };
  }

  /**
   * Asks a question about the links of a node. The answer stays bright on the map and the
   * rest is dimmed; a path has its arrows numbered. Fires no event.
   *
   * @returns False when the question names a node that the map does not have.
   */
  showReach(reach: ReachDef): boolean {
    const scene = this.#scene;
    if (!scene) return false;
    const { reach: spec } = readReach(reach, (id) => scene.index.ixById.has(id));
    const query = spec ? this.#reachQuery(spec) : null;
    if (!query) return false;
    this.#setReach(query);
    return true;
  }

  /** Ends the question about links. */
  hideReach(): void {
    this.#setReach(null);
  }

  /** The current filters: hidden link kinds and the tags in focus. */
  getFilters(): MapFilters {
    return {
      hiddenKinds: [...this.#hiddenKinds].sort(),
      tags: [...this.#tags].sort(),
      conditions: [...this.#conditions].sort(),
      arrows: this.#arrows,
      rules: [...this.#rules].sort(),
    };
  }

  /**
   * Sets the filters. Kinds and tags that the map does not have are ignored. Fires no event.
   * @example map.setFilters({ hiddenKinds: ["co-changes"], tags: ["team/payments"] });
   */
  setFilters(filters: Partial<MapFilters>): void {
    // The view no longer is what a perspective prepared.
    this.#markPerspective(null);
    this.#applyFilters({
      hiddenKinds: Array.isArray(filters.hiddenKinds)
        ? filters.hiddenKinds
        : [...this.#hiddenKinds],
      tags: Array.isArray(filters.tags) ? filters.tags : [...this.#tags],
      conditions: Array.isArray(filters.conditions) ? filters.conditions : [...this.#conditions],
      arrows: filters.arrows,
      rules: Array.isArray(filters.rules) ? filters.rules : undefined,
    });
  }

  /** The current view as plain data, or null while there is no map or no size. */
  getViewState(): ViewState | null {
    if (!this.#scene || !this.#hasSize()) return null;
    const anchor = anchorPlacement(this.#camera, this.#scene.layout);
    return {
      node: this.#idOf(this.#camera.anchor),
      x: (this.#viewport.width / 2 - anchor.left) / anchor.width,
      y: (this.#viewport.height / 2 - anchor.top) / anchor.height,
      w: this.#viewport.width / anchor.width,
      selected: this.#idOf(this.#selected),
      ...(this.#hiddenKinds.size > 0 ? { hiddenKinds: [...this.#hiddenKinds].sort() } : {}),
      ...(this.#tags.size > 0 ? { tags: [...this.#tags].sort() } : {}),
      ...(this.#conditions.size > 0 ? { conditions: [...this.#conditions].sort() } : {}),
      ...(this.#rules.size > 0 ? { rules: [...this.#rules].sort() } : {}),
      ...(this.#arrows !== this.#scene.arrows ? { arrows: this.#arrows } : {}),
      ...(this.sequenceOpen ? { sequence: true } : {}),
      ...(this.outlineOpen ? { outline: true } : {}),
      ...(this.#pathsNode !== null ? { paths: this.#idOf(this.#pathsNode)! } : {}),
      ...(this.#reach !== null ? { reach: this.reach! } : {}),
      ...(this.#matrixNode !== null ? { matrix: this.#idOf(this.#matrixNode)! } : {}),
      ...(this.#perspective !== null ? { perspective: this.#perspective } : {}),
    };
  }

  /**
   * Restores a view made by {@link getViewState}. A view that cannot be used (unknown node,
   * numbers that are not finite) falls back to the whole map. May be called before the map
   * has loaded: the view is then applied when the map is ready.
   */
  setViewState(state: ViewState): void {
    this.#endFlight();
    this.#pendingView = state;
    this.#applyPendingView();
  }

  // ---- Lifecycle, called by the browser -----------------------------------

  connectedCallback(): void {
    // A page may set `data` or `src` before this class is registered. Such a value sits on
    // the element as a plain property and hides the accessor above. Move it through the accessor.
    this.#upgradeProperty("data");
    this.#upgradeProperty("src");

    this.#context = this.#canvas.getContext("2d") as Ctx2D | null;
    this.#disposers.push(
      observeSurface(this.#canvas, (width, height, dpr) => this.#resize(width, height, dpr)),
      attachInput(this.#canvas, {
        begin: () => {
          this.#tooltip.hidden = true;
          this.#endFlight(true);
        },
        zoom: (px, py, factor) => this.#byReader(() => this.#zoom(px, py, factor)),
        pan: (dx, dy) => this.#byReader(() => this.#pan(dx, dy)),
        click: (px, py) => this.#clickAt(px, py),
        doubleClick: (px, py) => this.#doubleClickAt(px, py),
        hover: (px, py) => this.#hoverAt(px, py),
      }),
      this.#watchColorScheme(),
    );

    const src = this.getAttribute("src");
    // Load when the attribute names something that has not been loaded (or was interrupted).
    if (src !== null && src !== this.#loadedSrc) this.#load(src);
    this.#schedule();
  }

  disconnectedCallback(): void {
    for (const dispose of this.#disposers) dispose();
    this.#disposers = [];
    if (this.#frameHandle !== 0) cancelAnimationFrame(this.#frameHandle);
    this.#frameHandle = 0;
    this.#endFlight();
    // An interrupted load must start again when the element comes back.
    if (this.#loadAbort) this.#loadedSrc = null;
    this.#cancelLoad();
  }

  attributeChangedCallback(name: string, oldValue: string | null, newValue: string | null): void {
    if (name === "link-style") {
      this.#schedule(); // only the look of the arrows changes
      return;
    }
    if (name === "theme" || name === "style" || name === "class") {
      // Any of the three can change the colours: the look itself, or the page's variables.
      if (oldValue !== newValue) this.refreshTheme();
      return;
    }
    if (name === "perspective") {
      // Before the map is ready, the attribute is read when the map loads.
      if (newValue !== null && oldValue !== newValue && this.#scene) {
        void this.showPerspective(newValue);
      }
      return;
    }
    if (name !== "src" || oldValue === newValue) return;
    if (newValue === null) this.#cancelLoad();
    else if (this.isConnected) this.#load(newValue);
  }

  // ---- Data ----------------------------------------------------------------

  #upgradeProperty(name: "data" | "src"): void {
    if (!Object.hasOwn(this, name)) return;
    const value = (this as unknown as Record<string, unknown>)[name];
    delete (this as unknown as Record<string, unknown>)[name];
    (this as unknown as Record<string, unknown>)[name] = value;
  }

  #idOf(ix: number | null): NodeId | null {
    if (ix === null || ix === ROOT || !this.#scene) return null;
    return this.#scene.index.nodes[ix]?.id ?? null;
  }

  #applyData(value: unknown): void {
    this.#caches = createRenderCaches();
    this.#endFlight();
    this.#setSelected(null);
    this.#clearHover();
    if (value === null || value === undefined) {
      this.#map = null;
      this.#scene = null;
      this.#setStatus("empty");
      this.#schedule();
      return;
    }
    const result = validateMap(value);
    if (!result.ok) {
      this.#fail(result.problems);
      return;
    }
    const index = buildIndex(result.map);
    const { kinds } = resolveKinds(result.map.kinds);
    const links = buildLinks(index, result.map);
    const { config, problems: configProblems } = resolveConfig(result.map.config, this.#hostConfig);
    // The map's own settings were checked by the validation; only the host's are new here.
    const hostProblems = configProblems.slice(resolveConfig(result.map.config).problems.length);
    if (hostProblems.length > 0) {
      console.warn("pplot-map: some settings of the host page cannot be used.", hostProblems);
    }
    this.#config = config;
    // A layout stored in the map was computed with the map's settings. When the host page
    // changes layout settings, the stored layout no longer applies and a new one is computed.
    const { layout, problems: layoutProblems } = resolveLayout(
      index,
      result.map,
      siblingLinks(index, links),
      config.layout,
      overridesSection(this.#hostConfig, "layout"),
    );
    const warnings = [...result.problems, ...layoutProblems];
    if (warnings.length > 0) {
      console.warn(`pplot-map: ${warnings.length} warning(s) in the map data.`, warnings);
    }
    this.#map = result.map;
    const tagTree = buildTagTree(result.map);
    this.#scene = {
      index,
      layout,
      kinds,
      links,
      placements: new FramePlacements(index, layout),
      groups: new Map(),
      tagTree,
      conditions: conditionsOf(result.map.links ?? []),
      ...rulesOf(result.map, index),
      linkStyles: readLinkKinds(result.map.linkKinds).styles,
      crossing: crossingCounts(index, links),
      instances: instancesOf(index),
      symbolShapes: index.nodes.map((node, ix) => {
        const isContainer = index.children[ix]!.length > 0;
        const shape = kindOf(kinds, node, isContainer).shape;
        return !isContainer && SYMBOL_SHAPES.has(shape) ? shape : null;
      }),
      perspectives: readPerspectives(result.map.perspectives, (id) => index.ixById.has(id))
        .perspectives,
      processes: processesOf(tagTree, result.map.links ?? []),
      arrows: isArrowMode(result.map.arrows) ? result.map.arrows : "all",
      minimap: minimapNodes(index, layout, MINIMAP_DEPTH),
    };
    this.#arrows = this.#scene.arrows;
    this.#renderProcessBar();
    this.#renderPerspectiveMenu();
    this.#setStatus("ready");
    if (this.#pendingView) {
      this.#applyPendingView();
    } else {
      // The host page may name the perspective that the map starts with.
      const start = this.#perspectiveById(this.getAttribute("perspective"));
      if (start) this.#usePerspective(start);
      this.#fit();
    }
  }

  #fail(problems: Problem[]): void {
    this.#map = null;
    this.#scene = null;
    this.#endFlight();
    const first = problems.find((p) => p.severity === "error") ?? problems[0];
    this.#setStatus("error", first?.message);
    this.#schedule();
    const detail: DataErrorDetail = { problems };
    this.#emit("data-error", detail);
  }

  /** Fires an event that bubbles and crosses the shadow boundary, so any ancestor can listen. */
  #emit<T>(type: string, detail: T): void {
    this.dispatchEvent(new CustomEvent<T>(type, { bubbles: true, composed: true, detail }));
  }

  #cancelLoad(): void {
    this.#loadToken++;
    this.#loadAbort?.abort();
    this.#loadAbort = null;
    if (this.#status === "loading") this.#setStatus(this.#map ? "ready" : "empty");
  }

  async #load(url: string): Promise<void> {
    this.#cancelLoad();
    const token = this.#loadToken;
    const abort = new AbortController();
    this.#loadAbort = abort;
    this.#loadedSrc = url;
    // The previous map is dropped at once, so the old picture never sits under "Loading map…".
    this.#map = null;
    this.#scene = null;
    this.#endFlight();
    this.#setSelected(null);
    this.#clearHover();
    this.#setStatus("loading");
    this.#schedule();
    try {
      const response = await fetch(url, { signal: abort.signal });
      if (!response.ok) throw new Error(`the server answered ${response.status}`);
      const json: unknown = await response.json();
      if (token !== this.#loadToken) return; // A newer load or a data assignment took over.
      this.#loadAbort = null;
      this.#applyData(json);
    } catch (error) {
      if (token !== this.#loadToken) return;
      this.#loadAbort = null;
      const reason = error instanceof Error ? error.message : String(error);
      this.#fail([
        {
          severity: "error",
          code: "load-failed",
          message: `The map at "${url}" could not be read: ${reason}.`,
        },
      ]);
    }
  }

  // ---- Status and controls --------------------------------------------------

  #setStatus(status: MapStatus, detail?: string): void {
    this.#status = status;
    this.#showStatus(detail);
  }

  #showStatus(detail?: string): void {
    const status = this.#status;
    this.#statusElement.hidden = status === "ready";
    this.#controls.hidden = status !== "ready";
    if (status !== "ready") this.#legend.hidden = true;
    this.#search.hidden = status !== "ready";
    if (status !== "ready") {
      this.#crumbs.hidden = true;
      this.#minimapBox.hidden = true;
    }
    this.#perspectiveBox.hidden = status !== "ready" || !this.#scene?.perspectives.length;
    // The arrow menu is for maps that have arrows.
    this.#processBar.element.hidden = status !== "ready" || !this.#scene?.links.count;
    if (status === "ready") {
      this.#statusElement.textContent = "";
      return;
    }
    // textContent, never innerHTML: the detail can contain text from untrusted map data.
    this.#statusElement.textContent = detail
      ? `${STATUS_TEXT[status]} ${detail}`
      : STATUS_TEXT[status];
  }

  /**
   * The layer of controls over the map. It is one grid with named areas, so that no
   * control is placed on its own and none can cover another:
   *
   * - left: the toolbar (search, perspectives, breadcrumb line) at the top, the map key at
   *   the bottom;
   * - right: the detail panel at the top, and below it the list of keys or the minimap,
   *   beside the buttons. The panel gets only the height that the buttons leave.
   *
   * When the element is narrow (a container query in the stylesheet), the panel moves
   * below the toolbar and takes the full width. The layer lets presses through where it
   * has no control, so the map stays usable between them.
   */
  #buildChrome(): HTMLElement {
    const box = (className: string, ...children: HTMLElement[]) => {
      const element = document.createElement("div");
      element.className = className;
      element.append(...children);
      return element;
    };
    const toolbar = box(
      "",
      this.#search,
      this.#perspectiveBox,
      this.#processBar.element,
      this.#reachBar.element,
      this.#crumbs,
      this.#caption,
    );
    toolbar.removeAttribute("class");
    toolbar.setAttribute("part", "toolbar");
    this.#stack = box("stack", this.#help, this.#minimapBox);
    const corner = box("corner", this.#stack, this.#controls);
    return box(
      "chrome",
      box("frame", toolbar, this.#panel, this.#legend, this.#outline.element, corner),
    );
  }

  #buildControls(): HTMLElement {
    const group = document.createElement("div");
    group.setAttribute("part", "controls");
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", "Map controls");
    // The buttons are described as data: symbol, accessible name, action.
    const buttons: ReadonlyArray<readonly [string, string, () => void]> = [
      ["+", "Zoom in", () => this.#buttonZoom(this.#config.view.zoomStep)],
      ["−", "Zoom out", () => this.#buttonZoom(1 / this.#config.view.zoomStep)],
      ["↑", "Go up one level", () => void this.#up(true)],
      ["⤢", "Show the whole map", () => void this.#flyToNode(ROOT, true)],
      ["☰", "Map key and filters", () => this.#toggleLegend()],
      ["▤", "Outline of the whole map", () => this.#toggleOutline()],
      ["?", "Keys", () => this.#toggleHelp()],
    ];
    for (const [symbol, name, action] of buttons) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = symbol;
      button.title = name;
      button.setAttribute("aria-label", name);
      button.addEventListener("click", action);
      group.append(button);
    }
    return group;
  }

  #buttonZoom(factor: number): void {
    this.#endFlight(true);
    this.#byReader(() => this.#zoom(this.#viewport.width / 2, this.#viewport.height / 2, factor));
  }

  // ---- View ----------------------------------------------------------------

  #hasSize(): boolean {
    return this.#viewport.width > 0 && this.#viewport.height > 0;
  }

  #animationsEnabled(): boolean {
    if (this.hasAttribute("no-animation")) return false;
    return !globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  }

  #fit(): void {
    if (!this.#scene || !this.#hasSize()) {
      this.#fitPending = true;
      return;
    }
    this.#fitPending = false;
    const start = this.#startNode;
    this.#camera = fitNode(
      this.#scene.index,
      this.#scene.layout,
      start,
      this.#viewport,
      start === ROOT ? undefined : this.#paddingAround(start),
    );
    this.#schedule();
  }

  #applyPendingView(): void {
    const state = this.#pendingView;
    if (!state || !this.#scene || !this.#hasSize()) return;
    this.#pendingView = null;
    this.#fitPending = false;
    const { index, layout } = this.#scene;
    const anchor = state.node === null ? ROOT : index.ixById.get(state.node);
    const usable =
      anchor !== undefined &&
      [state.x, state.y, state.w].every((v) => typeof v === "number" && Number.isFinite(v)) &&
      state.w > 0;
    if (!usable) {
      this.#fit();
      return;
    }
    const width = this.#viewport.width / state.w;
    const height = width / ratioOf(layout, anchor);
    const camera: Camera = {
      anchor,
      left: this.#viewport.width / 2 - state.x * width,
      top: this.#viewport.height / 2 - state.y * height,
      width,
    };
    // A pan by nothing applies the usual limits and re-chooses the anchor.
    const restored = applyPan(camera, index, layout, this.#viewport, 0, 0);
    const root = nodePlacement(restored, index, layout, ROOT);
    const share = Math.max(root.width / this.#viewport.width, root.height / this.#viewport.height);
    const withinLimits =
      [restored.left, restored.top, restored.width, root.left, root.top, root.width].every(
        Number.isFinite,
      ) &&
      restored.width <= MAX_ANCHOR_WIDTH_PX &&
      share >= MIN_ROOT_VIEW_FRACTION * (1 - 1e-9);
    if (!withinLimits) {
      // A saved view may come from a URL that someone edited. Never show a broken picture.
      this.#fit();
      return;
    }
    this.#camera = restored;
    // Filters are part of a saved view. A view without them leaves the filters as they are.
    const hasFilters =
      state.hiddenKinds !== undefined ||
      state.tags !== undefined ||
      state.conditions !== undefined ||
      state.rules !== undefined ||
      state.arrows !== undefined;
    if (hasFilters) {
      this.#applyFilters({
        hiddenKinds: Array.isArray(state.hiddenKinds) ? state.hiddenKinds : [...this.#hiddenKinds],
        tags: Array.isArray(state.tags) ? state.tags : [...this.#tags],
        conditions: Array.isArray(state.conditions) ? state.conditions : [...this.#conditions],
        // A saved view without a mode has the map's own mode, and no rules in focus.
        arrows: state.arrows ?? this.#scene?.arrows,
        rules: Array.isArray(state.rules) ? state.rules : [],
      });
    }
    if (typeof state.perspective === "string") {
      const perspective = this.#perspectiveById(state.perspective);
      // A view that names a perspective but no filters takes the filters of the perspective.
      if (perspective && !hasFilters) {
        this.#usePerspective(perspective);
      } else {
        this.#markPerspective(perspective?.id ?? null);
      }
    }
    if (state.sequence === true) this.#renderSequence();
    else if (state.sequence === false) this.hideSequence();
    if (state.outline === true) this.showOutline();
    else if (state.outline === false) this.hideOutline();
    if (typeof state.paths === "string") {
      if (!this.showPaths(state.paths)) this.hidePaths();
    } else if (state.paths === null) {
      this.hidePaths();
    }
    if (state.reach !== undefined && (state.reach === null || !this.showReach(state.reach))) {
      this.hideReach();
    }
    if (typeof state.matrix === "string") {
      if (!this.showMatrix(state.matrix)) this.hideMatrix();
    } else if (state.matrix === null) {
      this.hideMatrix();
    }
    if (state.selected !== undefined) {
      this.#setSelected(
        state.selected === null ? null : (index.ixById.get(state.selected) ?? null),
      );
    }
    this.#schedule();
  }

  #zoom(px: number, py: number, factor: number): void {
    if (!this.#scene) return;
    const { index, layout } = this.#scene;
    this.#camera = applyZoom(this.#camera, index, layout, this.#viewport, px, py, factor);
    this.#schedule();
  }

  #pan(dx: number, dy: number): void {
    if (!this.#scene) return;
    const { index, layout } = this.#scene;
    this.#camera = applyPan(this.#camera, index, layout, this.#viewport, dx, dy);
    this.#schedule();
  }

  #resize(width: number, height: number, dpr: number): void {
    this.#endFlight();
    const old = this.#viewport;
    this.#viewport = { width, height };
    this.#dpr = dpr;
    if (this.#scene && this.#hasSize()) {
      // Compare with the last real size, so that hiding and showing the element keeps the view.
      const previous = old.width > 0 && old.height > 0 ? old : this.#lastSize;
      if (this.#pendingView) {
        this.#applyPendingView();
      } else if (this.#fitPending || !previous) {
        this.#fit();
      } else {
        // Keep the centre of the view where it was.
        this.#pan((width - previous.width) / 2, (height - previous.height) / 2);
      }
    }
    if (this.#hasSize()) this.#lastSize = this.#viewport;
    this.#schedule();
  }

  #watchColorScheme(): () => void {
    // The element is connected now, so the page's colour variables can be read.
    this.refreshTheme();
    const query = globalThis.matchMedia?.("(prefers-color-scheme: dark)");
    if (!query) return () => {};
    const update = () => this.refreshTheme();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }

  // ---- Flights ---------------------------------------------------------------

  #flyToNode(ix: number, byReader: boolean): Promise<void> {
    this.#endFlight();
    if (!this.#scene || !this.#hasSize()) return Promise.resolve();
    const { index, layout } = this.#scene;
    const isLeaf = ix !== ROOT && index.children[ix]!.length === 0;
    const padding =
      ix === ROOT
        ? undefined
        : isLeaf
          ? this.#config.view.flyPaddingLeaf
          : this.#config.view.flyPaddingContainer;
    const target = fitNode(index, layout, ix, this.#viewport, padding);
    // A detached element draws no frames, so a flight there could never finish: move at once.
    if (!this.#animationsEnabled() || !this.isConnected) {
      this.#camera = target;
      if (byReader) this.#movedByReader = true;
      this.#schedule();
      return Promise.resolve();
    }
    return new Promise<void>((done) => {
      this.#flight = {
        flight: flightBetween(this.#camera, target, index, layout, this.#config.flight),
        target,
        startMs: performance.now(),
        done,
        byReader,
      };
      this.#schedule();
    });
  }

  #up(byReader: boolean): Promise<void> {
    if (!this.#scene || !this.#hasSize()) return Promise.resolve();
    const { index, layout } = this.#scene;
    let here = locationOf(index, layout, this.#camera, this.#viewport, this.#config.detail);
    // A node without children that fills the view is never "open", so the search above does
    // not find it. The reader is then at that node, and up means its container.
    if (here === ROOT && this.#camera.anchor !== ROOT) here = this.#camera.anchor;
    return this.#flyToNode(here === ROOT ? ROOT : index.parent[here]!, byReader);
  }

  /**
   * Runs a camera change that the reader caused, and notes it for `view-change` when the
   * view really changed (a wheel turn at the zoom limit changes nothing).
   */
  #byReader(change: () => void): void {
    const before = this.#camera;
    change();
    const after = this.#camera;
    // Compared by value: a move that a limit cancelled gives a new object with the same numbers.
    const changed =
      after.anchor !== before.anchor ||
      after.left !== before.left ||
      after.top !== before.top ||
      after.width !== before.width;
    if (changed) this.#movedByReader = true;
  }

  /**
   * Stops a flight where it is and settles its promise. Safe to call when nothing is flying.
   * `byReader` says whether the reader ended it (input, or the flight arriving); only then
   * does a flight that the reader started count as a view change by the reader.
   */
  #endFlight(byReader = false): void {
    const active = this.#flight;
    if (!active) return;
    this.#flight = null;
    if (active.byReader && byReader) this.#movedByReader = true;
    active.done();
  }

  /** Moves the camera along the active flight. Returns true while the flight continues. */
  #advanceFlight(): boolean {
    const active = this.#flight;
    if (!active || !this.#scene) return false;
    const { index, layout } = this.#scene;
    const progress = (performance.now() - active.startMs) / active.flight.durationMs;
    if (progress >= 1) {
      this.#camera = active.target;
      this.#endFlight(true);
      return false;
    }
    const camera = active.flight.at(easeInOut(progress));
    this.#camera = normalizeAnchor(camera, index, layout, this.#viewport);
    return true;
  }

  // ---- Selection and the detail panel ----------------------------------------

  #setSelected(ix: number | null): void {
    this.#selected = ix;
    this.#selectedLink = null;
    this.#mirror.setSelected(ix);
    this.#renderPanel();
    if (this.outlineOpen && ix !== null) {
      // The outline follows the selection: its row is shown and its links are drawn.
      this.#outlineFocus = ix;
      this.#unfoldTo(ix);
    }
    this.#renderOutline();
    this.#schedule();
  }

  /** Adds an element with text to a parent. All text goes through textContent, never innerHTML. */
  #add(parent: HTMLElement, tag: string, text: string, className?: string): HTMLElement {
    const element = document.createElement(tag);
    element.textContent = text;
    if (className) element.className = className;
    parent.append(element);
    return element;
  }

  /** Fills the detail panel for the selected node, or hides it when nothing is selected. */
  #renderPanel(): void {
    const panel = this.#panel;
    panel.replaceChildren();
    this.#reachButton = null;
    const scene = this.#scene;
    const ix = this.#selected;
    if (scene && this.#selectedLink) {
      panel.hidden = false;
      this.#renderLinkPanel(panel, this.#selectedLink);
      return;
    }
    if (!scene || ix === null) {
      panel.hidden = true;
      return;
    }
    panel.hidden = false;
    const { index } = scene;
    const node = index.nodes[ix]!;
    const isContainer = index.children[ix]!.length > 0;
    this.#add(panel, "h2", labelOf(node));
    this.#add(panel, "div", `${kindOf(scene.kinds, node, isContainer).name} · ${node.id}`, "kind");
    const status = statusOf(node);
    if (status) {
      const line = this.#add(panel, "div", "", "status");
      const dot = this.#add(line, "span", "●", "dot");
      dot.style.color = this.#theme.status[status];
      dot.setAttribute("aria-hidden", "true");
      line.append(`Status: ${STATUS_LABELS[status]}`);
    }
    const owner = ownerOf(node);
    if (owner) {
      const line = this.#add(panel, "div", "Owner: ", "owner");
      // The owner may be a page in another system. Only a safe web address becomes a link.
      const href = safeHref(owner.url);
      if (href) {
        const link = this.#add(line, "a", owner.name) as HTMLAnchorElement;
        link.href = href;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
      } else {
        line.append(owner.name);
      }
    }
    if (node.summary) this.#add(panel, "p", node.summary);
    // A container with lanes has a second picture: its lanes as columns of names.
    if (lanePaths(index, scene.links, ix)) {
      const paths = this.#add(panel, "button", "Show as paths", "action") as HTMLButtonElement;
      paths.type = "button";
      paths.title = "The lanes as columns of names, with the paths through each item (key L)";
      paths.addEventListener("click", () => {
        if (this.#renderPaths(ix)) this.#viewChangedByReader();
      });
    }
    // A container whose children are linked has a third picture: the matrix of those links.
    if (dependencyMatrix(index, scene.links, ix)) {
      const matrix = this.#add(panel, "button", "Show as a matrix", "action") as HTMLButtonElement;
      matrix.type = "button";
      matrix.title =
        "The items inside as rows and columns, with the number of links between each two (key X)";
      matrix.addEventListener("click", () => {
        if (this.#renderMatrix(ix)) this.#viewChangedByReader();
      });
    }
    // Two questions about the links of the node: what it reaches, and the path to another.
    if (scene.links.count > 0) {
      const reach = this.#add(panel, "button", "Show what it reaches", "action");
      this.#reachButton = reach as HTMLButtonElement;
      this.#reachButton.type = "button";
      reach.title =
        "What this item leads to and what leads to it, through any number of links (key I)";
      reach.setAttribute(
        "aria-pressed",
        String(this.#reach?.node === ix && this.#reach.to === null),
      );
      reach.addEventListener("click", () => this.#toggleReachByReader(ix));
      const path = this.#add(panel, "button", "Find a path to…", "action") as HTMLButtonElement;
      path.type = "button";
      path.title = "The shortest chain of links between this item and another one (key T)";
      path.addEventListener("click", () => this.#startPathByReader(ix));
    }
    // A copy and its original lead to each other (C4: a container and where it runs).
    const original =
      typeof node.instanceOf === "string" ? scene.index.ixById.get(node.instanceOf) : undefined;
    if (original !== undefined) {
      this.#addLinkList(panel, "Instance of", [[original, scene.index.nodes[original]!.id]]);
    }
    const copies = scene.instances.get(ix) ?? [];
    this.#addLinkList(
      panel,
      "Runs as",
      copies.map((copy) => [copy, scene.index.nodes[copy]!.id]),
    );
    const parts = node.bar ?? [];
    if (parts.some((part) => part.label)) {
      // What the parts of the bar mean, with their values and shares.
      let total = 0;
      for (const part of parts) total += part.value;
      const list = this.#add(panel, "ul", "", "bar");
      for (const part of parts) {
        const item = this.#add(list, "li", "");
        const dot = this.#add(item, "span", "■", "dot");
        dot.style.color = this.#theme.tones[part.tone ?? "gray"];
        dot.setAttribute("aria-hidden", "true");
        const share = total > 0 ? Math.round((part.value / total) * 100) : 0;
        item.append(`${part.label ?? "other"}: ${part.value} (${share}%)`);
      }
    }
    if (node.fields && node.fields.length > 0) {
      // The fields in full: a card shows only as many as fit.
      const list = this.#add(panel, "dl", "", "fields");
      for (const field of node.fields) {
        this.#add(list, "dt", field.name);
        this.#add(list, "dd", field.type ?? "");
      }
    }
    if (node.doc) this.#add(panel, "pre", node.doc);
    const href = safeHref(node.url);
    if (href) {
      const link = this.#add(panel, "a", node.url ?? "") as HTMLAnchorElement;
      link.href = href;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    }

    // The links of this node and of everything inside it, by direction.
    const source = this.#map?.links ?? [];
    const outgoing: Array<[other: number, text: string]> = [];
    const incoming: Array<[other: number, text: string]> = [];
    for (let i = 0; i < scene.links.count; i++) {
      const from = scene.links.from[i]!;
      const to = scene.links.to[i]!;
      const fromInside = isAncestorOrSelf(index, ix, from);
      const toInside = isAncestorOrSelf(index, ix, to);
      if (fromInside === toInside) continue; // unrelated, or entirely inside the selected node
      const link = source[scene.links.original[i]!];
      const what = [link?.kind, link?.label ?? link?.protocol].filter(Boolean).join(": ");
      const other = fromInside ? to : from;
      const text = `${labelOf(index.nodes[other]!)}${what ? ` (${what})` : ""}`;
      (fromInside ? outgoing : incoming).push([other, text]);
    }
    this.#addLinkList(panel, "Goes to", outgoing);
    this.#addLinkList(panel, "Comes from", incoming);
  }

  /** Fills the panel for a selected arrow: its two ends and every link behind it. */
  #renderLinkPanel(panel: HTMLElement, pair: { from: number; to: number }): void {
    const scene = this.#scene;
    if (!scene) return;
    const { index } = scene;
    const source = this.#map?.links ?? [];
    const members = linksOfPair(index, scene.links, pair.from, pair.to);
    const fromLabel = labelOf(index.nodes[pair.from]!);
    const toLabel = labelOf(index.nodes[pair.to]!);
    this.#add(panel, "h2", `${fromLabel} → ${toLabel}`);
    this.#add(panel, "div", members.length === 1 ? "1 link" : `${members.length} links`, "kind");
    this.#addLinkList(panel, "Ends", [
      [pair.from, `From: ${fromLabel}`],
      [pair.to, `To: ${toLabel}`],
    ]);
    for (const i of members.slice(0, this.#config.panels.panelLinks)) {
      const link = source[scene.links.original[i]!];
      if (!link) continue;
      const caption = linkCaption({ ...link, protocol: undefined });
      const what = [link.kind, caption].filter(Boolean).join(": ");
      this.#add(panel, "h3", what || "link");
      if (link.protocol) this.#add(panel, "div", `Protocol: ${link.protocol}`, "kind");
      if (link.when) this.#add(panel, "div", `When: ${link.when}`, "kind");
      if (link.fromEnd !== undefined || link.toEnd !== undefined) {
        this.#add(panel, "div", `Ends: ${link.fromEnd ?? "–"} to ${link.toEnd ?? "–"}`, "kind");
      }
      // A link that breaks a rule says so, with the words of the rule.
      for (const rule of scene.brokenBy.get(scene.links.original[i]!) ?? []) {
        this.#add(panel, "div", `Breaks the rule: ${ruleText(rule)}`, "broken");
      }
      if (link.description) this.#add(panel, "p", link.description);
      if (link.async === true) this.#add(panel, "div", "The caller does not wait.", "kind");
      if (typeof link.returns === "string" && link.returns !== "") {
        this.#add(panel, "div", `Returns: ${link.returns}`, "kind");
      }
      if (link.payload !== undefined && link.payload !== null) {
        this.#add(panel, "div", "Example payload", "note");
        this.#add(panel, "pre", formatPayload(link.payload), "code");
      }
      const list = document.createElement("ul");
      const ends = [
        [scene.links.from[i]!, "from"],
        [scene.links.to[i]!, "to"],
      ] as const;
      for (const [end, prefix] of ends) {
        const item = document.createElement("li");
        this.#addNodeButton(item, end, `${prefix} ${labelOf(index.nodes[end]!)}`);
        list.append(item);
      }
      panel.append(list);
      // Extra data on a link is shown as "name: value" lines of plain text.
      if (link.meta && Object.keys(link.meta).length > 0) {
        const lines = Object.entries(link.meta).map(
          ([name, value]) =>
            `${name}: ${typeof value === "string" ? value : JSON.stringify(value)}`,
        );
        this.#add(panel, "pre", lines.join("\n"));
      }
    }
    if (members.length > this.#config.panels.panelLinks) {
      this.#add(
        panel,
        "div",
        `and ${members.length - this.#config.panels.panelLinks} more`,
        "note",
      );
    }
  }

  /** Adds a button that selects a node and flies to it. This is a reader action, so it fires events. */
  #addNodeButton(parent: HTMLElement, node: number, text: string): void {
    const button = this.#add(parent, "button", text) as HTMLButtonElement;
    button.type = "button";
    button.title = this.#idOf(node) ?? "";
    button.addEventListener("click", () => {
      const hadLink = this.#selectedLink !== null;
      this.#setSelected(node);
      if (hadLink) this.#emit("link-select", this.#linkDetail(null));
      this.#emit("node-select", this.#nodeDetail(node));
      void this.#flyToNode(node, true);
    });
  }

  #addLinkList(
    panel: HTMLElement,
    title: string,
    entries: Array<[other: number, text: string]>,
  ): void {
    if (entries.length === 0) return;
    this.#add(panel, "h3", `${title} (${entries.length})`);
    const list = document.createElement("ul");
    for (const [other, text] of entries.slice(0, this.#config.panels.panelLinks)) {
      const item = document.createElement("li");
      this.#addNodeButton(item, other, text);
      list.append(item);
    }
    panel.append(list);
    if (entries.length > this.#config.panels.panelLinks) {
      this.#add(
        panel,
        "div",
        `and ${entries.length - this.#config.panels.panelLinks} more`,
        "note",
      );
    }
  }

  // ---- Search ---------------------------------------------------------------------

  /** Shows the results for the text in the search box, or hides the list when it is empty. */
  #renderSearch(): void {
    const list = this.#searchResults;
    const scene = this.#scene;
    list.replaceChildren();
    const text = this.#searchInput.value;
    if (!scene || text.trim() === "") {
      list.hidden = true;
      return;
    }
    list.hidden = false;
    const found = findNodes(scene.index, text, this.#config.panels.searchResults);
    if (found.length === 0) {
      this.#add(list, "li", "Nothing found", "none");
      return;
    }
    for (const ix of found) {
      const node = scene.index.nodes[ix]!;
      const item = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      this.#add(button, "div", labelOf(node));
      // Where the item is: the path of the containers around it.
      const parent = scene.index.parent[ix]!;
      if (parent !== ROOT) this.#add(button, "div", scene.index.nodes[parent]!.id, "where");
      // Choosing a result is a reader action: it selects the item, flies to it and fires events.
      button.addEventListener("click", () => {
        if (this.#takePathEnd(ix)) {
          this.#searchInput.value = "";
          this.#renderSearch();
          return;
        }
        const hadLink = this.#selectedLink !== null;
        this.#placeCursor(ix);
        this.#setSelected(ix);
        if (hadLink) this.#emit("link-select", this.#linkDetail(null));
        this.#emit("node-select", this.#nodeDetail(ix));
        void this.#flyToNode(ix, true);
        this.#searchInput.value = "";
        this.#renderSearch();
      });
      item.append(button);
      list.append(item);
    }
  }

  // ---- Filters and the legend ---------------------------------------------------

  /** Sets the filters, keeping only values that exist in the current map. Fires no event. */
  #applyFilters(filters: FilterChange): void {
    if (isArrowMode(filters.arrows)) this.#arrows = filters.arrows;
    const scene = this.#scene;
    const kindNames = scene?.links.kindNames ?? [];
    const hidden = new Set<string>();
    for (const kind of filters.hiddenKinds) {
      if (typeof kind === "string" && (kind === "" || kindNames.includes(kind))) hidden.add(kind);
    }
    this.#hiddenKinds = hidden;
    if (hidden.size === 0 || !scene) {
      this.#hiddenKindFlags = undefined;
    } else {
      // One flag per kind at position `kind + 1`; position 0 is for links without a kind.
      const flags = new Uint8Array(kindNames.length + 1);
      if (hidden.has("")) flags[0] = 1;
      kindNames.forEach((name, position) => {
        if (hidden.has(name)) flags[position + 1] = 1;
      });
      this.#hiddenKindFlags = flags;
    }
    // Only tags that the map has are kept.
    const tags = new Set<string>();
    for (const tag of filters.tags) {
      const plain = normalizeTag(tag);
      if (scene?.tagTree.ixById.has(plain)) tags.add(plain);
    }
    // Another scenario starts at its own overview level.
    if (tags.size !== this.#tags.size || [...tags].some((tag) => !this.#tags.has(tag))) {
      this.#sequenceDepth = null;
    }
    this.#tags = tags;
    // Only conditions that the map's links have are kept.
    const known = new Set(scene?.conditions.map((condition) => condition.text) ?? []);
    this.#conditions = new Set(
      filters.conditions.filter((text) => typeof text === "string" && known.has(text)),
    );
    // Only rules that the map has and that some link breaks can be in focus.
    if (filters.rules !== undefined) {
      const broken = new Set(
        scene?.rules
          .filter((_, position) => scene.ruleReport.broken[position]!.length > 0)
          .map((rule) => rule.id),
      );
      this.#rules = new Set(filters.rules.filter((id) => broken.has(id)));
    }
    this.#tagMarks = null;
    if (
      scene &&
      this.#map &&
      (tags.size > 0 || this.#conditions.size > 0 || this.#rules.size > 0)
    ) {
      // Tags, conditions and rules mark together: a link is marked by any of them, and so
      // are its ends.
      const source = this.#map.links ?? [];
      const byTags =
        tags.size > 0 ? marksOfTags(scene.index, this.#map, tags) : { nodes: [], links: null };
      const byConditions = marksOfConditions(scene.index, source, this.#conditions);
      const byRules = marksOfRules(scene.index, source, scene.rules, scene.ruleReport, this.#rules);
      const flags =
        byTags.links || byConditions.links || byRules.links ? new Uint8Array(source.length) : null;
      if (flags) {
        for (let i = 0; i < flags.length; i++) {
          flags[i] =
            (byTags.links?.[i] ?? 0) | (byConditions.links?.[i] ?? 0) | (byRules.links?.[i] ?? 0);
        }
      }
      this.#tagMarks = {
        nodes: [...new Set([...byTags.nodes, ...byConditions.nodes, ...byRules.nodes])],
        links: flags && {
          flags,
          steps: Float64Array.from(source, (link) =>
            typeof link.step === "number" && link.step > 0 ? link.step : 0,
          ),
        },
      };
    }
    if (!this.#legend.hidden) this.#renderLegend();
    this.#renderProcessBar();
    // An open sequence follows the tags in focus, and closes when they hold no steps.
    if (this.sequenceOpen) this.#renderSequence();
    this.#schedule();
  }

  // ---- Arrow modes and processes ----------------------------------------------------

  /** Draws the arrow menu and the process buttons from the current state. */
  #renderProcessBar(): void {
    this.#processBar.render({
      mode: this.#arrows,
      processes: this.#scene?.processes ?? [],
      chosen: this.#tags,
    });
  }

  /**
   * The links the arrow mode lets through this frame, worked out again only when the mode,
   * the marks or the selection changed. The marks are a new object after every change of
   * the tags or conditions, so comparing them by identity is enough.
   */
  #drawnLinks(scene: Scene): Uint8Array | null {
    const marks = this.#marks?.links ?? null;
    // The arrows of a question are drawn in every mode: without them it has no answer.
    const mode = this.#reachShown && this.#arrows === "none" ? "processes" : this.#arrows;
    const cached = this.#drawn;
    if (
      cached &&
      cached.mode === mode &&
      cached.marks === marks &&
      cached.selected === this.#selected
    ) {
      return cached.links;
    }
    const links = drawnLinks(scene.index, scene.links, mode, marks?.flags ?? null, this.#selected);
    this.#drawn = { mode, marks, selected: this.#selected, links };
    return links;
  }

  // ---- Reach: what a node leads to, and the path between two nodes -----------------

  /** What decides which nodes and arrows are bright: the question about links, else the tags. */
  get #marks(): { nodes: number[]; links: LinkMarks | null } | null {
    return this.#reachShown ?? this.#tagMarks;
  }

  /** A checked question with node ids as a question with node indexes. */
  #reachQuery(spec: ReachSpec): ReachQuery | null {
    const ixById = this.#scene?.index.ixById;
    const node = ixById?.get(spec.node);
    const to = spec.to === null ? null : ixById?.get(spec.to);
    if (node === undefined || to === undefined) return null;
    return { node, direction: spec.direction, depth: spec.depth, to };
  }

  /** Puts a question about links into force, or ends it with null. Fires no event. */
  #setReach(query: ReachQuery | null): void {
    const scene = this.#scene;
    this.#pathFrom = null;
    this.#reach = scene ? query : null;
    this.#reachShown = null;
    if (scene && query) {
      const answer = answerReach(scene.index, scene.links, query);
      this.#reachShown = {
        answer,
        nodes: answer.nodes,
        links: marksOfReach(scene.links, this.#map?.links?.length ?? 0, answer),
      };
    }
    this.#renderReachBar();
    this.#schedule();
  }

  /** What the reach bar shows now, or null when there is no question. */
  #reachBarState(): ReachBarState | null {
    const scene = this.#scene;
    if (!scene) return null;
    const label = (node: number) => labelOf(scene.index.nodes[node]!);
    if (this.#pathFrom !== null) return { kind: "picking", label: label(this.#pathFrom) };
    const query = this.#reach;
    const answer = this.#reachShown?.answer;
    if (!query || !answer) return null;
    if (query.to !== null) {
      return {
        kind: "path",
        label: label(query.node),
        toLabel: label(query.to),
        links: answer.linkCount,
        found: answer.found,
        reversed: answer.reversed,
      };
    }
    return {
      kind: "reach",
      label: label(query.node),
      direction: query.direction,
      depth: query.depth,
      items: answer.nodes.length - 1,
      links: answer.linkCount,
    };
  }

  /** Draws the reach bar, and the state of the panel's button for the selected node. */
  #renderReachBar(): void {
    this.#reachBar.render(this.#reachBarState());
    const asked = this.#reach !== null && this.#reach.to === null;
    this.#reachButton?.setAttribute(
      "aria-pressed",
      String(asked && this.#reach?.node === this.#selected),
    );
  }

  /** The reader changed the question: says the answer and tells the page. */
  #reachChangedByReader(): void {
    const state = this.#reachBarState();
    if (state) this.#mirror.announce(reachSummary(state));
    this.#viewChangedByReader();
  }

  /**
   * The reader asked what a node reaches: with the button of the panel, or the key I.
   * Asking again for the same node ends the question.
   */
  #toggleReachByReader(node: number): void {
    const current = this.#reach;
    if (current && current.node === node && current.to === null) {
      this.#closeReachByReader();
      return;
    }
    this.#setReach({ node, direction: "both", depth: 0, to: null });
    this.#reachChangedByReader();
  }

  /** The reader chose another direction or distance in the reach bar. */
  #changeReachByReader(change: Partial<Pick<ReachQuery, "direction" | "depth">>): void {
    if (!this.#reach) return;
    this.#setReach({ ...this.#reach, ...change });
    this.#reachChangedByReader();
  }

  /** The reader ended the question, or stopped choosing the end of a path. */
  #closeReachByReader(): void {
    if (this.#pathFrom !== null && this.#reach !== null) {
      // Only the choosing ends: the question that was shown before stays.
      this.#pathFrom = null;
      this.#renderReachBar();
      return;
    }
    if (this.#reach === null && this.#pathFrom === null) return;
    this.#setReach(null);
    this.#mirror.announce("Back to the whole map.");
    this.#viewChangedByReader();
  }

  /**
   * The reader wants a path from a node: with the button of the panel, or the key T. The
   * next item the reader chooses, on the map or in the search, is the other end.
   */
  #startPathByReader(node: number): void {
    this.#pathFrom = node;
    this.#renderReachBar();
    const state = this.#reachBarState();
    if (state) this.#mirror.announce(reachSummary(state));
  }

  /**
   * While the reader is choosing the other end of a path: takes the node as that end, and
   * moves the view to where both ends are.
   *
   * @returns True when the choice was used, so that the node is not also selected.
   */
  #takePathEnd(node: number | null): boolean {
    const scene = this.#scene;
    const from = this.#pathFrom;
    if (!scene || from === null || node === null) return false;
    // The start itself is no end: the reader goes on choosing.
    if (node === from) return true;
    this.#setReach({ node: from, direction: "both", depth: 0, to: node });
    this.#reachChangedByReader();
    void this.#flyToNode(lowestCommonAncestor(scene.index, from, node), true);
    return true;
  }

  /** The reader chose an arrow mode: from the menu, or with the key A. */
  #setArrowsByReader(mode: ArrowMode): void {
    if (mode === this.#arrows) return;
    this.#filterByReader({ ...this.getFilters(), arrows: mode });
    this.#mirror.announce(`${ARROW_MODE_LABELS[mode]}.`);
  }

  /**
   * The reader pressed a process (see `ProcessBarHost.choose`). Tags in focus that are not
   * processes (owners, technologies) stay in focus; a tag above a process, which would
   * cover all processes below it, is dropped when one process is chosen alone.
   */
  #chooseProcess(tag: string, adding: boolean): void {
    const scene = this.#scene;
    if (!scene) return;
    const processTags = scene.processes.map((process) => process.tag);
    const isProcess = (chosen: string) => processTags.includes(chosen);
    const coversProcess = (chosen: string) =>
      processTags.some((process) => isChosen(process, new Set([chosen])));
    const chosen = [...this.#tags].filter(isProcess);
    let next: string[];
    let others: string[];
    if (adding) {
      next = chosen.includes(tag) ? chosen.filter((t) => t !== tag) : [...chosen, tag];
      others = [...this.#tags].filter((t) => !isProcess(t));
    } else {
      next = chosen.length === 1 && chosen[0] === tag ? [] : [tag];
      others = [...this.#tags].filter((t) => !isProcess(t) && !coversProcess(t));
    }
    this.#filterByReader({ ...this.getFilters(), tags: [...others, ...next] });
    const process = scene.processes.find((p) => p.tag === tag);
    if (process) {
      const state = next.includes(tag) ? "chosen" : "no longer chosen";
      this.#mirror.announce(`Process ${process.label} ${state}.`);
    }
  }

  /**
   * Chooses the process before (`direction` -1) or after (1) the one in focus, alone: the
   * keys [ and ]. With none in focus, ] takes the first and [ the last.
   */
  #stepProcess(direction: 1 | -1): void {
    const processes = this.#scene?.processes ?? [];
    if (processes.length === 0) return;
    const current = processes.findIndex((process) => this.#tags.has(process.tag));
    const next =
      current < 0
        ? direction > 0
          ? 0
          : processes.length - 1
        : (current + direction + processes.length) % processes.length;
    this.#chooseProcess(processes[next]!.tag, false);
  }

  /** A filter change made by the reader: apply it and tell the page. */
  #filterByReader(filters: FilterChange): void {
    if (this.#perspective !== null) {
      this.#markPerspective(null);
      this.#emit<PerspectiveEventDetail>("perspective-change", { perspective: null });
    }
    this.#applyFilters(filters);
    this.#emit<MapFilters>("filter-change", this.getFilters());
    // The filters are part of the view, so pages that store the view hear about it too.
    this.#movedByReader = true;
    this.#schedule();
  }

  // ---- Perspectives ----------------------------------------------------------------

  #perspectiveById(id: string | null): Perspective | null {
    if (id === null) return null;
    return this.#scene?.perspectives.find((perspective) => perspective.id === id) ?? null;
  }

  /** Fills the menu with the perspectives of the current map. */
  #renderPerspectiveMenu(): void {
    const menu = this.#perspectiveMenu;
    menu.replaceChildren();
    // The first entry stands for "no perspective": the reader's own view.
    const addOption = (text: string, value: string, title: string) => {
      const option = document.createElement("option");
      option.textContent = text;
      option.value = value;
      if (title !== "") option.title = title;
      menu.append(option);
    };
    addOption("Perspective…", "", "");
    for (const { label, id, description } of this.#scene?.perspectives ?? []) {
      addOption(label, id, description);
    }
    this.#markPerspective(null);
  }

  /** Remembers which perspective is in use and shows it in the menu. Changes nothing else. */
  #markPerspective(id: string | null): void {
    this.#perspective = id;
    this.#perspectiveMenu.value = id ?? "";
    const perspectives = this.#scene?.perspectives ?? [];
    const position = perspectives.findIndex((perspective) => perspective.id === id);
    const description = perspectives[position]?.description ?? "";
    this.#perspectiveMenu.title = description;
    // The steps end at the first and the last perspective. From no perspective, both work.
    this.#perspectiveSteps[0].disabled = position === 0;
    this.#perspectiveSteps[1].disabled = position === perspectives.length - 1;
    // The caption says where the reader is among the perspectives, and what this one shows.
    this.#caption.replaceChildren();
    this.#caption.hidden = position < 0 || description === "";
    if (!this.#caption.hidden) {
      this.#add(this.#caption, "span", `${position + 1} of ${perspectives.length}`, "place");
      this.#caption.append(description);
    }
  }

  /**
   * The reader goes to the next or the previous perspective: with the buttons beside the
   * menu, or the keys "." and ",". From no perspective, the next one is the first and the
   * previous one is the last. At either end nothing happens.
   */
  #stepPerspective(direction: 1 | -1): void {
    const perspectives = this.#scene?.perspectives ?? [];
    if (perspectives.length === 0) return;
    const current = perspectives.findIndex((perspective) => perspective.id === this.#perspective);
    const start = current >= 0 ? current : direction > 0 ? -1 : perspectives.length;
    const next = perspectives[start + direction];
    if (!next) return;
    this.#perspectiveMenu.value = next.id;
    this.#choosePerspective();
  }

  /**
   * Puts a perspective into force, except for the camera: filters, sequence, and the node
   * that the view starts on. Fires no event.
   */
  #usePerspective(perspective: Perspective): void {
    const scene = this.#scene;
    if (!scene) return;
    this.#applyFilters({
      hiddenKinds: hiddenKindsOf(perspective, scene.links.kindNames),
      tags: perspective.tags,
      conditions: perspective.conditions,
      arrows: perspective.arrows ?? scene.arrows,
      rules: perspective.rules,
    });
    if (perspective.sequence) this.#renderSequence();
    else this.hideSequence();
    const paths =
      perspective.paths === null ? undefined : scene.index.ixById.get(perspective.paths);
    if (paths === undefined || !this.#renderPaths(paths)) this.hidePaths();
    this.#setReach(perspective.reach ? this.#reachQuery(perspective.reach) : null);
    const matrix =
      perspective.matrix === null ? undefined : scene.index.ixById.get(perspective.matrix);
    if (matrix === undefined || !this.#renderMatrix(matrix)) this.hideMatrix();
    this.#startNode =
      perspective.focus === null ? ROOT : (scene.index.ixById.get(perspective.focus) ?? ROOT);
    this.#markPerspective(perspective.id);
  }

  /** The reader chose an entry of the menu. */
  #choosePerspective(): void {
    const perspective = this.#perspectiveById(this.#perspectiveMenu.value);
    if (!perspective) {
      // "No perspective": the view stays as it is; only the name is dropped.
      if (this.#perspective === null) return;
      this.#markPerspective(null);
      this.#emit<PerspectiveEventDetail>("perspective-change", { perspective: null });
      this.#viewChangedByReader();
      return;
    }
    const hadLink = this.#selectedLink !== null;
    const hadNode = this.#selected !== null;
    this.#usePerspective(perspective);
    this.#setSelected(null);
    if (hadLink) this.#emit("link-select", this.#linkDetail(null));
    if (hadNode) this.#emit("node-select", this.#nodeDetail(null));
    this.#emit<MapFilters>("filter-change", this.getFilters());
    this.#emit<PerspectiveEventDetail>("perspective-change", { perspective: perspective.id });
    const about = perspective.description === "" ? "" : ` ${perspective.description}`;
    this.#mirror.announce(`Perspective ${perspective.label}.${about}`);
    this.#viewChangedByReader();
    void this.#flyToNode(this.#startNode, true);
  }

  /** Free space around a node that the view is fitted to, as a share of the view. */
  #paddingAround(ix: number): number {
    const isLeaf = this.#scene?.index.children[ix]?.length === 0;
    return isLeaf ? this.#config.view.flyPaddingLeaf : this.#config.view.flyPaddingContainer;
  }

  #toggleLegend(): void {
    this.#legend.hidden = !this.#legend.hidden;
    if (!this.#legend.hidden) {
      // The map key and the outline share one place.
      this.hideOutline();
      this.#renderLegend();
    }
  }

  // ---- Outline ----------------------------------------------------------------

  #toggleOutline(): void {
    if (this.outlineOpen) this.hideOutline();
    else this.showOutline();
  }

  /** Draws the outline from the current map, folds, filter, selection and place of the view. */
  #renderOutline(): void {
    const scene = this.#scene;
    if (!scene || !this.outlineOpen) return;
    const { index } = scene;
    const filter = this.#outlineFilter.trim();
    const keep =
      filter === "" ? null : withAncestors(index, findNodes(index, filter, index.nodes.length));
    const { rows, truncated } = outlineRows(index, this.#outlineOpen, keep, MAX_OUTLINE_ROWS);
    const nodes = rows.map((row) => row.node);
    const focus =
      this.#outlineFocus !== null && nodes.includes(this.#outlineFocus) ? this.#outlineFocus : null;
    this.#outline.render({
      rows,
      truncated,
      labelOf: (node) => labelOf(index.nodes[node]!),
      colorOf: (node) =>
        this.#theme.tones[
          kindOf(scene.kinds, index.nodes[node]!, index.children[node]!.length > 0).tone
        ],
      incoming: scene.crossing.incoming,
      outgoing: scene.crossing.outgoing,
      selected: this.#selected,
      here: new Set(this.#crumbPath),
      focus,
      arcs: focus === null ? [] : rowLinks(index, scene.links, focus, nodes),
      filter: this.#outlineFilter,
    });
  }

  /** Unfolds the containers around a node, so that its row is shown. */
  #unfoldTo(node: number | null): void {
    const scene = this.#scene;
    if (!scene || node === null) return;
    for (let at = scene.index.parent[node]!; at !== ROOT; at = scene.index.parent[at]!) {
      this.#outlineOpen.add(at);
    }
  }

  /** The reader chose a row: select the item and fly there, as a search result does. */
  #chooseFromOutline(node: number): void {
    const hadLink = this.#selectedLink !== null;
    this.#outlineFocus = node;
    this.#setSelected(node);
    if (hadLink) this.#emit("link-select", this.#linkDetail(null));
    this.#emit("node-select", this.#nodeDetail(node));
    void this.#flyToNode(node, true);
  }

  /** Adds one chip (a small toggle button with a count) to a parent. */
  #addChip(
    parent: HTMLElement,
    text: string,
    count: number | null,
    pressed: boolean,
    onClick: () => void,
  ): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "chip";
    button.setAttribute("aria-pressed", String(pressed));
    button.append(text);
    if (count !== null) this.#add(button, "span", String(count), "count");
    button.addEventListener("click", onClick);
    parent.append(button);
    return button;
  }

  /**
   * Lists the numbered links of the tags in focus, in their order: the steps of a scenario.
   * Clicking a step flies to the smallest container that holds both of its ends.
   */
  #renderSteps(legend: HTMLElement): void {
    const scene = this.#scene;
    const marks = this.#tagMarks?.links;
    if (!scene || !marks || !this.#map) return;
    const source = this.#map.links ?? [];
    const steps = source
      .map((link, position) => ({ link, position }))
      .filter(({ position }) => marks.flags[position] === 1 && marks.steps[position]! > 0)
      .sort(
        (a, b) => marks.steps[a.position]! - marks.steps[b.position]! || a.position - b.position,
      );
    if (steps.length === 0) return;
    this.#add(legend, "h3", "Steps");
    const open = this.#addChip(legend, "Show as a sequence", null, true, () => {
      if (this.#renderSequence()) this.#viewChangedByReader();
    });
    open.style.marginBlockEnd = "6px";
    const list = this.#add(legend, "ol", "", "steps");
    for (const { link, position } of steps) {
      const from = scene.index.ixById.get(link.from);
      const to = scene.index.ixById.get(link.to);
      if (from === undefined || to === undefined) continue;
      const item = this.#add(list, "li", "") as HTMLLIElement;
      item.value = marks.steps[position]!;
      const names = `${labelOf(scene.index.nodes[from]!)} → ${labelOf(scene.index.nodes[to]!)}`;
      const caption = link.label ?? link.protocol ?? link.kind ?? "";
      // The caption of the call first, then its two ends on a second, quieter line.
      const button = this.#add(item, "button", caption === "" ? names : caption);
      (button as HTMLButtonElement).type = "button";
      if (caption !== "") this.#add(button, "span", names, "ends");
      button.addEventListener("click", () => {
        void this.#flyToNode(lowestCommonAncestor(scene.index, from, to), true);
      });
    }
  }

  /** Tells the page that the reader changed something that belongs to the saved view. */
  #viewChangedByReader(): void {
    this.#movedByReader = true;
    this.#schedule();
  }

  #closePathsByReader(): void {
    this.hidePaths();
    this.#viewChangedByReader();
    this.#mirror.tree.focus();
  }

  /**
   * Draws the paths view for a container. Returns false, and hides the view, when the
   * container has fewer than two lanes. The sequence view closes: one picture covers the map.
   */
  #renderPaths(container: number): boolean {
    const scene = this.#scene;
    const map = this.#map;
    const model = scene && map ? lanePaths(scene.index, scene.links, container) : null;
    if (!scene || !map || !model) {
      this.hidePaths();
      return false;
    }
    this.hideSequence();
    this.hideMatrix();
    const { index } = scene;
    const box = this.#pathsBox;
    // Another container starts without kept paths.
    if (this.#pathsNode !== container) this.#pathsPinned = null;
    this.#pathsNode = container;
    box.replaceChildren();
    box.hidden = false;

    const title = labelOf(index.nodes[container]!);
    const bar = this.#add(box, "div", "", "bar");
    this.#add(bar, "h2", title);
    const show = this.#addChip(bar, "Show on the map", null, true, () => {
      if (this.#pathsPinned !== null) this.#leavePathsTo(this.#pathsPinned);
    });
    show.classList.add("show");
    show.title = "Go to the item whose paths are kept shown";
    show.disabled = this.#pathsPinned === null;
    const download = this.#addChip(bar, "Download SVG", null, true, () => this.#downloadPaths());
    download.classList.add("download");
    download.title = "Save this picture as an SVG file";
    const back = this.#addChip(bar, "Back to the map", null, true, () =>
      this.#closePathsByReader(),
    );
    back.classList.add("back");

    const pinned = model.items.findIndex((item) => item.node === this.#pathsPinned);
    const picture = buildPathsView(
      {
        model,
        title,
        pinned: pinned < 0 ? null : pinned,
        ...describePaths(index, scene.links, map.links ?? [], model),
        onPin: (item) => {
          this.#pathsPinned = item === null ? null : model.items[item]!.node;
          show.disabled = item === null;
        },
        onChoose: (item) => this.#leavePathsTo(model.items[item]!.node),
      },
      (name) => document.createElementNS(SVG_NS, name),
    );
    const scroller = this.#add(box, "div", "", "scroller");
    scroller.append(picture);
    const hint =
      "Point at a name to see its paths. Click to keep them shown. Double-click, or press Enter, to see the item on the map.";
    this.#add(box, "p", hint, "hint");
    return true;
  }

  /** Leaves the paths view for an item on the map: selects it and flies there. */
  #leavePathsTo(node: number): void {
    this.hidePaths();
    const hadLink = this.#selectedLink !== null;
    this.#placeCursor(node);
    this.#setSelected(node);
    if (hadLink) this.#emit("link-select", this.#linkDetail(null));
    this.#emit("node-select", this.#nodeDetail(node));
    this.#viewChangedByReader();
    void this.#flyToNode(node, true);
  }

  /** Saves the paths view that is shown as an SVG file, named after its container. */
  #downloadPaths(): void {
    this.#saveSvg(this.exportPaths(), this.#pathsNode, "paths");
  }

  /** Saves the matrix that is shown as an SVG file, named after its container. */
  #downloadMatrix(): void {
    this.#saveSvg(this.exportMatrix(), this.#matrixNode, "matrix");
  }

  /**
   * Gives the browser a picture to save as a file named after a node.
   *
   * @param fallback The name of the file when the node's name has no letter or digit.
   */
  #saveSvg(text: string | null, node: number | null, fallback: string): void {
    if (text === null || node === null || !this.#scene) return;
    // The name keeps letters, digits and dashes only: map text never reaches a path as is.
    const name = labelOf(this.#scene.index.nodes[node]!)
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, "-");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([text], { type: "image/svg+xml" }));
    link.download = `${name.replace(/^-+|-+$/g, "") || fallback}.svg`;
    link.click();
    // The address is only needed for the click; free it once the browser has taken it.
    setTimeout(() => URL.revokeObjectURL(link.href), 0);
  }

  // ---- The matrix view ----------------------------------------------------------------

  /** True while a picture covers the map: the sequence, the paths or the matrix. */
  get #covered(): boolean {
    return this.sequenceOpen || this.pathsOpen || this.matrixOpen;
  }

  #closeMatrixByReader(): void {
    this.hideMatrix();
    this.#viewChangedByReader();
    this.#mirror.tree.focus();
  }

  /**
   * Draws the matrix of a container. Returns false, and hides the view, when no link joins
   * two of its children. The other pictures close: one picture covers the map.
   */
  #renderMatrix(container: number): boolean {
    const scene = this.#scene;
    const map = this.#map;
    const model = scene && map ? dependencyMatrix(scene.index, scene.links, container) : null;
    if (!scene || !map || !model) {
      this.hideMatrix();
      return false;
    }
    this.hideSequence();
    this.hidePaths();
    const { index } = scene;
    const box = this.#matrixBox;
    this.#matrixNode = container;
    box.replaceChildren();
    box.hidden = false;

    const title = labelOf(index.nodes[container]!);
    const bar = this.#add(box, "div", "", "bar");
    this.#add(bar, "h2", title);
    const download = this.#addChip(bar, "Download SVG", null, true, () => this.#downloadMatrix());
    download.classList.add("download");
    download.title = "Save this picture as an SVG file";
    const back = this.#addChip(bar, "Back to the map", null, true, () =>
      this.#closeMatrixByReader(),
    );
    back.classList.add("back");

    const picture = buildMatrixView(
      {
        model,
        title,
        ...describeMatrix(index, scene.links, map.links ?? [], model),
        onChooseItem: (item) => this.#leaveMatrixTo(model.items[item]!),
        onChooseCell: (row, column) =>
          this.#leaveMatrixToLink(container, model.items[row]!, model.items[column]!),
      },
      (name) => document.createElementNS(SVG_NS, name),
    );
    const scroller = this.#add(box, "div", "", "scroller");
    scroller.append(picture);
    const hint = `${matrixSummary(model)} A row leads to its columns, and an item comes before what it uses. Click a square to see its arrow on the map, or a name to see the item.`;
    this.#add(box, "p", hint, "hint");
    return true;
  }

  /** Leaves the matrix for an item on the map: selects it and flies there. */
  #leaveMatrixTo(node: number): void {
    this.hideMatrix();
    const hadLink = this.#selectedLink !== null;
    this.#placeCursor(node);
    this.#setSelected(node);
    if (hadLink) this.#emit("link-select", this.#linkDetail(null));
    this.#emit("node-select", this.#nodeDetail(node));
    this.#viewChangedByReader();
    void this.#flyToNode(node, true);
  }

  /** Leaves the matrix for the arrow between two items: selects it and shows the container. */
  #leaveMatrixToLink(container: number, from: number, to: number): void {
    this.hideMatrix();
    const hadNode = this.#selected !== null;
    const pair = { from, to };
    this.#selectLink(pair);
    if (hadNode) this.#emit("node-select", this.#nodeDetail(null));
    this.#emit("link-select", this.#linkDetail(pair));
    this.#viewChangedByReader();
    void this.#flyToNode(container, true);
  }

  #closeSequenceByReader(): void {
    this.hideSequence();
    this.#viewChangedByReader();
    this.#mirror.tree.focus();
  }

  /**
   * Draws the sequence view for the tags in focus. Returns false, and hides the view, when
   * the tags mark no links with step numbers.
   */
  #renderSequence(): boolean {
    const scene = this.#scene;
    const map = this.#map;
    const box = this.#sequenceBox;
    const scenario =
      scene && map ? scenarioSequence(scene.index, map, this.#tags, this.#sequenceDepth) : null;
    if (!scene || !map || !scenario) {
      this.hideSequence();
      return false;
    }
    const { sequence, overview } = scenario;
    const { index } = scene;
    const links = map.links ?? [];
    // One picture covers the map: the paths view and the matrix close.
    this.hidePaths();
    this.hideMatrix();
    box.replaceChildren();
    box.hidden = false;

    // The bar: what is shown, how detailed, the picture as a file, and the way back.
    const bar = this.#add(box, "div", "", "bar");
    this.#add(bar, "h2", this.#scenarioTitle());
    const depth = Math.min(this.#sequenceDepth ?? overview, sequence.deepest);
    const setDepth = (next: number) => {
      this.#sequenceDepth = next;
      this.#renderSequence();
      // Rebuilding removed the button that had the focus: give it back to the same button.
      const again = this.#sequenceBox.querySelector<HTMLButtonElement>(
        next < depth ? "button.fewer" : "button.more",
      );
      (again?.disabled
        ? this.#sequenceBox.querySelector<HTMLButtonElement>("button.back")
        : again
      )?.focus();
    };
    const fewer = this.#addChip(bar, "Fewer participants", null, true, () => setDepth(depth - 1));
    fewer.classList.add("fewer");
    fewer.title = "Show each participant by the container around it";
    // A level with one participant for everything says nothing: the way down ends before it.
    fewer.disabled = depth <= overview;
    const more = this.#addChip(bar, "More participants", null, true, () => setDepth(depth + 1));
    more.classList.add("more");
    more.title = "Show the exact items that take part";
    more.disabled = depth >= sequence.deepest;
    const download = this.#addChip(bar, "Download SVG", null, true, () => this.#downloadSequence());
    download.classList.add("download");
    download.title = "Save this picture as an SVG file";
    const back = this.#addChip(bar, "Back to the map", null, true, () =>
      this.#closeSequenceByReader(),
    );
    back.classList.add("back");

    const leaveTo = (node: number) => {
      this.hideSequence();
      void this.#flyToNode(node, true);
    };
    const picture = buildSequenceView(
      {
        sequence,
        blocks: scenario.blocks,
        settings: this.#config.sequence,
        ...describeSequence(index, scene.kinds, links, sequence, this.#theme),
        onParticipant: (position) => leaveTo(sequence.participants[position]!),
        onGroup: (position) => leaveTo(sequence.groups[position]!.node),
        onRow: (position) => {
          const link = links[sequence.steps[sequence.rows[position]!.step]!.link]!;
          const from = index.ixById.get(link.from)!;
          const to = index.ixById.get(link.to)!;
          leaveTo(lowestCommonAncestor(index, from, to));
        },
      },
      (name) => document.createElementNS(SVG_NS, name),
    );
    const scroller = this.#add(box, "div", "", "scroller");
    scroller.append(picture);
    return true;
  }

  /** The labels of the tags in focus, as the title of the sequence. */
  #scenarioTitle(): string {
    const tree = this.#scene?.tagTree;
    if (!tree) return "";
    return [...this.#tags]
      .sort()
      .map((tag) => tree.tags[tree.ixById.get(tag)!]?.label ?? tag)
      .join(" · ");
  }

  /** Saves the sequence that is shown as an SVG file, named after the scenario. */
  #downloadSequence(): void {
    const text = this.exportSequence();
    if (text === null) return;
    // The name keeps letters, digits and dashes only: map text never reaches a path as is.
    const name = this.#scenarioTitle()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, "-");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([text], { type: "image/svg+xml" }));
    link.download = `${name.replace(/^-+|-+$/g, "") || "sequence"}.svg`;
    link.click();
    // The address is only needed for the click; free it once the browser has taken it.
    setTimeout(() => URL.revokeObjectURL(link.href), 0);
  }

  /** Builds the legend: link kinds and tags as chips, and a key for the kind marks. */
  #renderLegend(): void {
    const legend = this.#legend;
    const scene = this.#scene;
    legend.replaceChildren();
    if (!scene) return;

    // Link kinds, most frequent first. A pressed chip means "shown".
    const kindCounts = new Map<string, number>();
    for (let i = 0; i < scene.links.count; i++) {
      const kind = scene.links.kind[i]! >= 0 ? scene.links.kindNames[scene.links.kind[i]!]! : "";
      kindCounts.set(kind, (kindCounts.get(kind) ?? 0) + 1);
    }
    if (kindCounts.size > 0) {
      this.#add(legend, "h3", "Links");
      const chips = this.#add(legend, "div", "", "chips");
      const ordered = [...kindCounts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
      for (const [kind, count] of ordered) {
        const shown = !this.#hiddenKinds.has(kind);
        this.#addChip(chips, kind === "" ? "other" : kind, count, shown, () => {
          const hidden = new Set(this.#hiddenKinds);
          if (hidden.has(kind)) hidden.delete(kind);
          else hidden.add(kind);
          this.#filterByReader({
            hiddenKinds: [...hidden],
            tags: [...this.#tags],
            conditions: [...this.#conditions],
          });
        });
      }
    }

    // Tags, as a tree. Any number can be in focus. A tag in focus covers the tags below it.
    const tree = scene.tagTree;
    if (tree.tags.length > 0) {
      this.#add(legend, "h3", "Tags");
      const list = this.#add(legend, "div", "", "tags");
      list.setAttribute("role", "group");
      list.setAttribute("aria-label", "Tags");
      const addRows = (positions: readonly number[], covered: boolean) => {
        for (const position of positions) {
          const tag = tree.tags[position]!;
          const chosen = this.#tags.has(tag.id);
          const row = this.#add(list, "div", "", "tagrow");
          row.style.paddingInlineStart = `${tag.depth * 14}px`;
          const button = this.#addChip(
            row,
            tag.label,
            tag.nodeCount + tag.linkCount,
            chosen || covered,
            () => {
              const next = new Set(this.#tags);
              if (chosen) next.delete(tag.id);
              else next.add(tag.id);
              this.#filterByReader({
                hiddenKinds: [...this.#hiddenKinds],
                tags: [...next],
                conditions: [...this.#conditions],
              });
            },
          );
          button.classList.add("tag");
          if (tag.description) button.title = tag.description;
          // A tag below a chosen tag is in focus through its parent; it has no own switch.
          if (covered && !chosen) button.disabled = true;
          addRows(tag.children, covered || chosen);
        }
      };
      addRows(tree.top, false);
      this.#add(legend, "div", "Pick tags to dim everything without them.", "note");
      this.#renderSteps(legend);
    }

    // Conditions of links: picking one keeps the links that need it bright.
    if (scene.conditions.length > 0) {
      this.#add(legend, "h3", "Conditions");
      const chips = this.#add(legend, "div", "", "chips");
      chips.setAttribute("role", "group");
      chips.setAttribute("aria-label", "Conditions");
      for (const { text, count } of scene.conditions) {
        const chosen = this.#conditions.has(text);
        const button = this.#addChip(chips, text, count, chosen, () => {
          const next = new Set(this.#conditions);
          if (chosen) next.delete(text);
          else next.add(text);
          this.#filterByReader({
            hiddenKinds: [...this.#hiddenKinds],
            tags: [...this.#tags],
            conditions: [...next],
          });
        });
        button.classList.add("tag");
      }
      this.#add(legend, "div", "Pick conditions to see the links that need them.", "note");
    }

    // Rules: what the links must not do. Picking one keeps the links that break it bright.
    if (scene.rules.length > 0) {
      this.#add(legend, "h3", "Rules");
      const chips = this.#add(legend, "div", "", "chips");
      chips.setAttribute("role", "group");
      chips.setAttribute("aria-label", "Rules");
      scene.rules.forEach((rule, position) => {
        const count = scene.ruleReport.broken[position]!.length;
        const chosen = this.#rules.has(rule.id);
        const button = this.#addChip(chips, rule.id, count, chosen, () => {
          const next = new Set(this.#rules);
          if (chosen) next.delete(rule.id);
          else next.add(rule.id);
          this.#filterByReader({
            hiddenKinds: [...this.#hiddenKinds],
            tags: [...this.#tags],
            conditions: [...this.#conditions],
            rules: [...next],
          });
        });
        button.classList.add("tag", count > 0 ? "broken" : "holds");
        const about = rule.description === "" ? "" : `${rule.description} `;
        button.title =
          count > 0 ? `${about}Broken by ${count} link(s).` : `${about}No link breaks it.`;
        // A rule that holds has nothing to show.
        button.disabled = count === 0;
      });
      const total = scene.rules.filter(
        (_, position) => scene.ruleReport.broken[position]!.length > 0,
      ).length;
      this.#add(
        legend,
        "div",
        total === 0
          ? "No link breaks a rule."
          : "Pick a rule to see the links that break it. The number counts those links.",
        "note",
      );
    }

    // The key: which mark stands for which kind, for the kinds this map uses.
    const used = new Map<string, ResolvedKind>();
    scene.index.nodes.forEach((node, ix) => {
      const kind = kindOf(scene.kinds, node, scene.index.children[ix]!.length > 0);
      used.set(kind.name, kind);
    });
    this.#add(legend, "h3", "Kinds");
    const key = this.#add(legend, "div", "", "key");
    for (const kind of [...used.values()].sort((a, b) => a.name.localeCompare(b.name))) {
      const row = this.#add(key, "div", "");
      const mark = this.#add(row, "span", MARK_SYMBOLS[kind.mark], "mark");
      mark.style.color = this.#theme.tones[kind.tone];
      row.append(kind.name);
    }
    if (
      this.#hiddenKinds.size > 0 ||
      this.#tags.size > 0 ||
      this.#conditions.size > 0 ||
      this.#rules.size > 0
    ) {
      const reset = this.#addChip(legend, "Show everything", null, true, () => {
        this.#filterByReader({ hiddenKinds: [], tags: [], conditions: [], rules: [] });
      });
      reset.style.marginBlockStart = "8px";
    }
  }

  // ---- Keyboard ----------------------------------------------------------------

  /** The keyboard focus entered the tree: make sure there is a cursor and show the focus ring. */
  #onTreeFocus(): void {
    const scene = this.#scene;
    if (!scene) return;
    this.#keyboardActive = true;
    if (this.#cursor === null) {
      const start = this.#selected ?? scene.index.topLevel[0];
      if (start === undefined) return;
      this.#placeCursor(start);
    } else if (this.shadowRoot?.activeElement === this.#mirror.tree) {
      // The focus landed on the tree itself, not on an item: hand it to the cursor's item.
      this.#placeCursor(this.#cursor);
    }
    this.#schedule();
  }

  /** Puts the cursor on a node, rebuilds the hidden tree for its level, and keeps the focus on it. */
  #placeCursor(ix: number): void {
    const scene = this.#scene;
    if (!scene) return;
    this.#cursor = ix;
    // Rebuilding the tree removes the item that has the focus. A browser then reports that
    // the focus left the tree, which would switch the keyboard mode off. So the mode is
    // remembered before the rebuild and restored after it, together with the focus.
    const wasActive = this.#keyboardActive;
    const item = this.#mirror.render(scene.index, scene.kinds, ix, this.#selected);
    this.#keyboardActive = wasActive;
    if (wasActive) item.focus({ preventScroll: true });
    this.#schedule();
  }

  #onKey(event: KeyboardEvent): void {
    const scene = this.#scene;
    // Keys with Ctrl, Alt or Cmd belong to the browser or the page.
    if (!scene || event.ctrlKey || event.altKey || event.metaKey) return;
    // With Shift, the arrow keys move the view (a hotkey), not the cursor.
    if (event.shiftKey && event.key.startsWith("Arrow")) return;
    const action = keyAction(scene.index, this.#cursor, event.key);
    if (!action) return;
    event.preventDefault(); // otherwise arrow keys and Space would scroll the page
    if (action.kind === "move") {
      this.#placeCursor(action.to);
      // Show the level the cursor is on: the container around it, or the whole map.
      void this.#flyToNode(scene.index.parent[action.to]!, true);
    } else if (action.kind === "select") {
      const node = this.#cursor;
      if (node === null || this.#takePathEnd(node)) return;
      const hadLink = this.#selectedLink !== null;
      if (node === this.#selected && !hadLink) return;
      this.#setSelected(node);
      if (hadLink) this.#emit("link-select", this.#linkDetail(null));
      this.#emit("node-select", this.#nodeDetail(node));
      this.#mirror.announce(
        `${labelOf(scene.index.nodes[node]!)} selected. Details are in the panel.`,
      );
    } else if (action.kind === "clear") {
      // Escape first ends the question about links, then clears the selection.
      if (this.#reach !== null || this.#pathFrom !== null) {
        this.#closeReachByReader();
        return;
      }
      const hadLink = this.#selectedLink !== null;
      const hadNode = this.#selected !== null;
      if (!hadLink && !hadNode) {
        // With nothing selected, Escape steps out: one level up.
        void this.#up(true);
        return;
      }
      this.#setSelected(null);
      if (hadLink) this.#emit("link-select", this.#linkDetail(null));
      if (hadNode) this.#emit("node-select", this.#nodeDetail(null));
      this.#mirror.announce("Selection cleared.");
    }
  }

  /**
   * A key was pressed anywhere inside the element. Hotkeys act from every place except a
   * text field or a menu, where the keys belong to the control.
   */
  #onHotkey(event: KeyboardEvent): void {
    const scene = this.#scene;
    if (!scene || event.defaultPrevented) return;
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const target = event.composedPath()[0] ?? event.target;
    if (target instanceof HTMLInputElement || target instanceof HTMLSelectElement) return;
    if (event.key === "Escape" && !this.#help.hidden) {
      event.preventDefault();
      this.#toggleHelp();
      return;
    }
    const action = hotkeyAction(event.key, event.shiftKey);
    if (action) {
      // While a picture covers the map, only the keys that still make sense act.
      const allowed: ReadonlyArray<HotkeyAction["kind"]> = [
        "sequence",
        "paths",
        "matrix",
        "help",
        "perspective",
        "perspective-step",
        "perspectives",
      ];
      if (this.#covered && !allowed.includes(action.kind)) return;
      event.preventDefault();
      this.#runHotkey(action);
      return;
    }
    // A cursor key pressed outside the tree (for example after a click on the map) goes to
    // the tree: the focus moves there, and the key acts as if it was pressed there.
    const inTree = target instanceof Node && this.#mirror.tree.contains(target);
    const onButton = target instanceof HTMLButtonElement || target instanceof SVGElement;
    if (inTree || onButton || this.#covered || !CURSOR_KEYS.has(event.key)) return;
    if (event.key === " " || event.key === "Enter") return; // nothing is under a cursor yet
    if (event.key === "Escape") {
      // Escape clears the selection or goes up. It does not start the keyboard cursor.
      this.#onKey(event);
      return;
    }
    const hadCursor = this.#cursor !== null;
    this.#mirror.tree.focus();
    // Without a cursor, the focus itself has put the cursor on the first item: that is the
    // step this key press asked for.
    if (hadCursor) this.#onKey(event);
    else event.preventDefault();
  }

  /** Does what a hotkey asks for. Every action is one the reader can also do with the mouse. */
  #runHotkey(action: HotkeyAction): void {
    const scene = this.#scene;
    if (!scene) return;
    if (action.kind === "pan") {
      const step =
        this.#config.view.panStep * Math.min(this.#viewport.width, this.#viewport.height);
      this.#endFlight(true);
      // The view goes one way, so the picture goes the other way.
      this.#byReader(() => this.#pan(-action.dx * step, -action.dy * step));
    } else if (action.kind === "zoom") {
      // The key says the direction; the size of the step is a setting.
      const step = this.#config.view.zoomStep;
      this.#buttonZoom(action.direction > 0 ? step : 1 / step);
    } else if (action.kind === "fit") {
      void this.#flyToNode(ROOT, true);
    } else if (action.kind === "up") {
      void this.#up(true);
    } else if (action.kind === "into") {
      // The cursor, else the selection, else the item in the centre of the view.
      const item =
        (this.#keyboardActive ? this.#cursor : null) ?? this.#selected ?? this.#centreNode;
      if (item !== null) void this.#flyToNode(item, true);
    } else if (action.kind === "search") {
      if (!this.#search.hidden && this.getAttribute("search") !== "none") this.#searchInput.focus();
    } else if (action.kind === "map-key") {
      this.#toggleLegend();
    } else if (action.kind === "outline") {
      this.#toggleOutline();
    } else if (action.kind === "perspectives") {
      if (!this.#perspectiveBox.hidden) this.#perspectiveMenu.focus();
    } else if (action.kind === "perspective") {
      const perspective = scene.perspectives[action.number - 1];
      if (!perspective) return;
      this.#perspectiveMenu.value = perspective.id;
      this.#choosePerspective();
    } else if (action.kind === "perspective-step") {
      this.#stepPerspective(action.direction);
    } else if (action.kind === "sequence") {
      if (this.sequenceOpen) this.#closeSequenceByReader();
      else if (this.#renderSequence()) this.#viewChangedByReader();
    } else if (action.kind === "paths") {
      if (this.pathsOpen) this.#closePathsByReader();
      else if (this.showPaths()) this.#viewChangedByReader();
    } else if (action.kind === "matrix") {
      if (this.matrixOpen) this.#closeMatrixByReader();
      else if (this.showMatrix()) this.#viewChangedByReader();
    } else if (action.kind === "reach" || action.kind === "path-to") {
      // The cursor, else the selection, else the item in the centre of the view.
      const item =
        (this.#keyboardActive ? this.#cursor : null) ?? this.#selected ?? this.#centreNode;
      if (item === null || scene.links.count === 0) return;
      if (action.kind === "reach") this.#toggleReachByReader(item);
      else this.#startPathByReader(item);
    } else if (action.kind === "arrows") {
      if (scene.links.count > 0) this.#setArrowsByReader(nextArrowMode(this.#arrows));
    } else if (action.kind === "process") {
      this.#stepProcess(action.direction);
    } else {
      this.#toggleHelp();
    }
  }

  // ---- Breadcrumbs and minimap ------------------------------------------------------

  /**
   * Finds the item in the centre of the view and shows the path to it as breadcrumbs.
   * The item is the card or the open container under the middle point of the view; where
   * there is only ground, it is the container that the view is inside of. Arrows do not count.
   */
  #updateLocation(): void {
    const scene = this.#scene;
    if (!scene || !this.#hasSize()) return;
    const { index, layout } = scene;
    const detail = this.#config.detail;
    const under = hitTest(
      index,
      layout,
      this.#camera,
      this.#viewport,
      detail,
      this.#viewport.width / 2,
      this.#viewport.height / 2,
    );
    const node = under ?? locationOf(index, layout, this.#camera, this.#viewport, detail);
    this.#centreNode = node === ROOT ? null : node;
    const path = node === ROOT ? [] : pathTo(index, node);
    const same =
      path.length === this.#crumbPath.length && path.every((ix, i) => ix === this.#crumbPath[i]);
    if (same && this.#crumbs.hidden === (path.length === 0)) return;
    this.#crumbPath = path;
    this.#renderCrumbs();
    // The outline marks the path to the place of the view.
    this.#renderOutline();
  }

  /** Builds the breadcrumb line: the whole map first, then every container down to the item. */
  #renderCrumbs(): void {
    const scene = this.#scene;
    const crumbs = this.#crumbs;
    const path = this.#crumbPath;
    crumbs.hidden = !scene || path.length === 0;
    if (!scene || path.length === 0) return;
    // A crumb with the keyboard focus keeps it when the line is built again.
    const focused = this.#focusedCrumb;
    // The path changed, so an open menu no longer belongs to a crumb of the line.
    this.#crumbMenu.close();
    const list = this.#crumbList;
    list.replaceChildren();
    const addCrumb = (text: string, node: number, isLast: boolean, title = text) => {
      const item = this.#add(list, "li", "");
      const button = this.#add(item, "button", text) as HTMLButtonElement;
      button.type = "button";
      button.className = "crumb";
      button.title = title;
      button.dataset.crumb = String(node);
      if (isLast) button.setAttribute("aria-current", "location");
      button.addEventListener("click", () => void this.#flyToNode(node, true));
      // The separator after a crumb opens the menu of the items inside that crumb.
      const inside = node === ROOT ? scene.index.topLevel : scene.index.children[node]!;
      if (inside.length === 0) return button;
      const separator = this.#add(item, "button", "›") as HTMLButtonElement;
      separator.type = "button";
      separator.className = "separator";
      separator.dataset.inside = String(node);
      separator.setAttribute("aria-haspopup", "menu");
      separator.setAttribute("aria-expanded", "false");
      separator.setAttribute(
        "aria-label",
        node === ROOT ? "Items of the map" : `Items inside ${text}`,
      );
      separator.addEventListener("click", () => this.#toggleCrumbMenu(node, separator));
      return button;
    };
    // The first crumb is the whole map. Its text is fixed and short: the title of a map is
    // often the name of its top item, which is the next crumb.
    addCrumb(
      "Map",
      ROOT,
      false,
      this.#map?.title ? `${this.#map.title}: the whole map` : "The whole map",
    );
    path.forEach((ix, position) => {
      addCrumb(labelOf(scene.index.nodes[ix]!), ix, position === path.length - 1);
    });
    if (focused !== null) {
      const buttons = [...list.querySelectorAll<HTMLButtonElement>("button.crumb")];
      (buttons.find((button) => button.dataset.crumb === focused) ?? buttons.at(-1))?.focus();
    }
  }

  /** Opens the menu of the items inside a crumb, or closes it when it is open for that crumb. */
  #toggleCrumbMenu(node: number, separator: HTMLButtonElement): void {
    const menu = this.#crumbMenu;
    const wasOpenHere = menu.parent === node;
    this.#closeCrumbMenu();
    if (wasOpenHere) return;
    // The menu hangs below the line, with its left edge at the separator. It may be as
    // wide and as high as the room that is left in the element.
    const left = separator.offsetLeft;
    menu.element.style.insetInlineStart = `${left}px`;
    menu.element.style.maxInlineSize = `${Math.max(160, this.#viewport.width - left - 36)}px`;
    menu.element.style.setProperty(
      "--menu-height",
      `${Math.max(120, this.#viewport.height - 140)}px`,
    );
    separator.setAttribute("aria-expanded", "true");
    menu.open(node);
  }

  #closeCrumbMenu(): void {
    this.#crumbMenu.close();
    for (const open of this.#crumbList.querySelectorAll('.separator[aria-expanded="true"]')) {
      open.setAttribute("aria-expanded", "false");
    }
  }

  /** The id of the item in the centre of the view, where the breadcrumb line ends, or null. */
  get location(): NodeId | null {
    return this.#idOf(this.#centreNode);
  }

  /** Draws the minimap, or hides it while the view shows the whole map. */
  #drawMinimap(): void {
    const scene = this.#scene;
    const box = this.#minimapBox;
    if (!scene || !this.#hasSize()) return;
    const { index, layout } = scene;
    const root = nodePlacement(this.#camera, index, layout, ROOT);
    const zoomedIn =
      root.width > this.#viewport.width * MINIMAP_FROM_ZOOM ||
      root.height > this.#viewport.height * MINIMAP_FROM_ZOOM;
    box.hidden = !zoomedIn;
    if (!zoomedIn) return;

    // The picture has the shape of the whole map and fits into a fixed box.
    let width = MINIMAP_WIDTH_PX;
    let height = width / layout.rootRatio;
    if (height > MINIMAP_MAX_HEIGHT_PX) {
      height = MINIMAP_MAX_HEIGHT_PX;
      width = height * layout.rootRatio;
    }
    const canvas = this.#minimapCanvas;
    const dpr = this.#dpr;
    const pixelWidth = Math.round(width * dpr);
    const pixelHeight = Math.round(height * dpr);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
      canvas.style.inlineSize = `${width}px`;
      canvas.style.blockSize = `${height}px`;
    }
    const ctx = canvas.getContext("2d") as Ctx2D | null;
    if (!ctx) return;
    const theme = this.#theme;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = theme.background;
    ctx.fillRect(0, 0, width, height);
    for (const node of scene.minimap) {
      const isContainer = index.children[node.ix]!.length > 0;
      const tone = kindOf(scene.kinds, index.nodes[node.ix]!, isContainer).tone;
      // Outer items are pale areas; the items inside them are small marks in their tone.
      ctx.globalAlpha = node.depth === 0 ? 1 : MINIMAP_INNER_ALPHA;
      ctx.fillStyle = node.depth === 0 ? theme.tints[tone] : theme.tones[tone];
      ctx.fillRect(node.x * width, node.y * height, node.w * width, node.h * height);
    }
    // The frame of the view. Deep inside the map it would be too small to see, so it has a
    // smallest size and then marks the place only.
    const view = viewOnMap(root, this.#viewport);
    const frameWidth = Math.max(MINIMAP_MIN_FRAME_PX, Math.min(1, view.w) * width);
    const frameHeight = Math.max(MINIMAP_MIN_FRAME_PX, Math.min(1, view.h) * height);
    const centreX = clamp((view.x + view.w / 2) * width, 0, width);
    const centreY = clamp((view.y + view.h / 2) * height, 0, height);
    ctx.beginPath();
    ctx.rect(centreX - frameWidth / 2, centreY - frameHeight / 2, frameWidth, frameHeight);
    ctx.globalAlpha = MINIMAP_FRAME_FILL_ALPHA;
    ctx.fillStyle = theme.accent;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = theme.accent;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  /** Brings the place under a point of the minimap (in page coordinates) into the view. */
  #showMinimapPoint(clientX: number, clientY: number): void {
    const scene = this.#scene;
    if (!scene || !this.#hasSize()) return;
    const box = this.#minimapCanvas.getBoundingClientRect();
    if (!(box.width > 0 && box.height > 0)) return;
    const point = {
      x: clamp((clientX - box.left) / box.width, 0, 1),
      y: clamp((clientY - box.top) / box.height, 0, 1),
    };
    const root = nodePlacement(this.#camera, scene.index, scene.layout, ROOT);
    const { dx, dy } = moveToShow(point, root, this.#viewport);
    this.#endFlight(true);
    this.#byReader(() => this.#pan(dx, dy));
  }

  /**
   * The boxes of the controls that are visible now, in the element's own pixels. Drawing
   * uses them to keep labels out from under the controls.
   */
  #coveredBoxes(): ScreenBox[] {
    const host = this.getBoundingClientRect();
    const controls = [
      this.#searchInput,
      this.#perspectiveMenu,
      this.#crumbList,
      this.#panel,
      this.#legend,
      this.#help,
      this.#minimapBox,
      this.#controls,
    ];
    const boxes: ScreenBox[] = [];
    for (const control of controls) {
      const rect = control.getBoundingClientRect();
      // A hidden control has an empty box.
      if (rect.width <= 0 || rect.height <= 0) continue;
      boxes.push({
        left: rect.left - host.left,
        top: rect.top - host.top,
        width: rect.width,
        height: rect.height,
      });
    }
    return boxes;
  }

  /** Shows or hides the list of keys. The list is made from the table of keys. */
  #toggleHelp(): void {
    const help = this.#help;
    help.hidden = !help.hidden;
    this.#stack.classList.toggle("help-open", !help.hidden);
    if (help.hidden) return;
    help.replaceChildren();
    this.#add(help, "h3", "Keys");
    const list = this.#add(help, "dl", "");
    for (const { keys, does } of KEY_HELP) {
      this.#add(this.#add(list, "dt", ""), "kbd", keys);
      this.#add(list, "dd", does);
    }
  }

  // ---- Pointing ----------------------------------------------------------------

  #nodeAt(px: number, py: number): number | null {
    if (!this.#scene || !this.#hasSize()) return null;
    const { index, layout } = this.#scene;
    return hitTest(index, layout, this.#camera, this.#viewport, this.#config.detail, px, py);
  }

  #nodeDetail(ix: number | null): NodeEventDetail {
    const node = ix === null ? null : (this.#scene?.index.nodes[ix] ?? null);
    return { id: node?.id ?? null, node };
  }

  /**
   * What is under a point: a card, an arrow, or the frame of an open container.
   * Arrows lie over frames and under cards, so a card wins over an arrow, and an arrow wins
   * over the frame behind it.
   */
  #thingAt(px: number, py: number): { node: number | null; arrow: number | null } {
    const node = this.#nodeAt(px, py);
    const isCard = node !== null && (this.#scene?.placements.presence[node] ?? 0) >= 0.5;
    if (isCard) return { node, arrow: null };
    const arrow = arrowAt(this.#arrowShapes, px, py);
    return arrow === null ? { node, arrow: null } : { node: null, arrow };
  }

  #linkDetail(pair: { from: number; to: number } | null): LinkEventDetail {
    const scene = this.#scene;
    if (!scene || !pair) return { from: null, to: null, links: [] };
    const source = this.#map?.links ?? [];
    const members = linksOfPair(scene.index, scene.links, pair.from, pair.to);
    return {
      from: this.#idOf(pair.from),
      to: this.#idOf(pair.to),
      links: members.map((i) => source[scene.links.original[i]!]!),
    };
  }

  #selectLink(pair: { from: number; to: number } | null): void {
    this.#selected = null;
    this.#selectedLink = pair;
    this.#renderPanel();
    this.#schedule();
  }

  #clickAt(px: number, py: number): void {
    // A label at the edge of the view names something off screen: a click goes there.
    const target = edgeLabelAt(this.#edgeLabels, px, py);
    if (target !== null) {
      void this.#flyToNode(target, true);
      return;
    }
    const { node, arrow } = this.#thingAt(px, py);
    if (this.#takePathEnd(node)) return;
    const group = arrow === null ? undefined : this.#scene?.groups.get(arrow);
    if (group) {
      const pair = { from: group.from, to: group.to };
      const same = this.#selectedLink?.from === pair.from && this.#selectedLink?.to === pair.to;
      if (same) return;
      const hadNode = this.#selected !== null;
      this.#selectLink(pair);
      if (hadNode) this.#emit("node-select", this.#nodeDetail(null));
      this.#emit("link-select", this.#linkDetail(pair));
      return;
    }
    const hadLink = this.#selectedLink !== null;
    if (node === this.#selected && !hadLink) return;
    const nodeChanged = node !== this.#selected;
    // The keyboard cursor follows the pointer, so that keys continue from the clicked item.
    if (node !== null) this.#placeCursor(node);
    this.#setSelected(node);
    if (hadLink) this.#emit("link-select", this.#linkDetail(null));
    if (nodeChanged) this.#emit("node-select", this.#nodeDetail(node));
  }

  #doubleClickAt(px: number, py: number): void {
    const ix = this.#nodeAt(px, py);
    void this.#flyToNode(ix ?? ROOT, true);
  }

  /** Counts the links of a node (and of everything inside it) by direction and kind. */
  #relationSummary(ix: number): { out: Map<string, number>; in: Map<string, number> } {
    const scene = this.#scene;
    const out = new Map<string, number>();
    const into = new Map<string, number>();
    if (!scene) return { out, in: into };
    const { index, links } = scene;
    for (let i = 0; i < links.count; i++) {
      const fromInside = isAncestorOrSelf(index, ix, links.from[i]!);
      const toInside = isAncestorOrSelf(index, ix, links.to[i]!);
      if (fromInside === toInside) continue;
      const kind = links.kind[i]! >= 0 ? links.kindNames[links.kind[i]!]! : "links";
      const counts = fromInside ? out : into;
      counts.set(kind, (counts.get(kind) ?? 0) + 1);
    }
    return { out, in: into };
  }

  /** Shows the tooltip for the node or arrow under the pointer, or hides it. */
  #showTooltip(
    px: number | null,
    py: number | null,
    node: number | null,
    arrow: number | null,
  ): void {
    const tip = this.#tooltip;
    const scene = this.#scene;
    const group = arrow === null ? undefined : scene?.groups.get(arrow);
    if (!scene || px === null || py === null || (node === null && !group)) {
      tip.hidden = true;
      return;
    }
    tip.replaceChildren();
    const { index } = scene;
    const listKinds = (counts: Map<string, number>) =>
      [...counts].map(([kind, count]) => `${kind} ${count}`).join(" · ");
    if (node !== null) {
      const data = index.nodes[node]!;
      const inside = index.children[node]!.length;
      const kind = kindOf(scene.kinds, data, inside > 0).name;
      this.#add(tip, "div", inside > 0 ? `${kind} · ${inside} inside` : kind, "kind");
      this.#add(tip, "div", labelOf(data), "name");
      if (data.subtitle) this.#add(tip, "div", data.subtitle, "note");
      const status = statusOf(data);
      if (status) this.#add(tip, "div", `Status: ${STATUS_LABELS[status]}`);
      const owner = ownerOf(data);
      if (owner) this.#add(tip, "div", `Owner: ${owner.name}`);
      // The bar itself has no room for words: its parts are named here.
      const named = (data.bar ?? []).filter((part) => part.label);
      if (named.length > 0) {
        this.#add(
          tip,
          "div",
          named.map((part) => `${part.label} ${part.value}`).join(" · "),
          "note",
        );
      }
      if (data.tags && data.tags.length > 0) this.#add(tip, "div", data.tags.join(" · "), "note");
      const relations = this.#relationSummary(node);
      if (relations.out.size > 0) this.#add(tip, "div", `→ ${listKinds(relations.out)}`);
      if (relations.in.size > 0) this.#add(tip, "div", `← ${listKinds(relations.in)}`);
    } else if (group) {
      const members = linksOfPair(index, scene.links, group.from, group.to);
      const counts = new Map<string, number>();
      for (const i of members) {
        const kind =
          scene.links.kind[i]! >= 0 ? scene.links.kindNames[scene.links.kind[i]!]! : "links";
        counts.set(kind, (counts.get(kind) ?? 0) + 1);
      }
      this.#add(tip, "div", members.length === 1 ? "link" : `${members.length} links`, "kind");
      const from = labelOf(index.nodes[group.from]!);
      const to = labelOf(index.nodes[group.to]!);
      this.#add(tip, "div", `${from} → ${to}`, "name");
      this.#add(tip, "div", listKinds(counts));
      this.#add(tip, "div", "Click for details", "note");
    }
    tip.hidden = false;
    // Beside the pointer, moved back inside when it would leave the map.
    const offset = 14;
    const width = tip.offsetWidth || 220;
    const height = tip.offsetHeight || 80;
    const left = px + offset + width > this.#viewport.width ? px - offset - width : px + offset;
    const top = py + offset + height > this.#viewport.height ? py - offset - height : py + offset;
    tip.style.left = `${Math.max(4, left)}px`;
    tip.style.top = `${Math.max(4, top)}px`;
  }

  /** Forgets the hovered node without an event, for when the map itself goes away. */
  #clearHover(): void {
    this.#hovered = null;
    this.#tooltip.hidden = true;
    this.#hoveredArrow = null;
    this.#arrowShapes.length = 0;
    this.#edgeLabels.length = 0;
    this.#hiddenParts.length = 0;
    this.#cursor = null;
    this.#mirror.clear();
    this.#hiddenKinds = new Set();
    this.#hiddenKindFlags = undefined;
    this.#tags = new Set();
    this.#conditions = new Set();
    this.#rules = new Set();
    this.#tagMarks = null;
    this.#arrows = "all";
    this.#drawn = null;
    this.#reach = null;
    this.#reachShown = null;
    this.#pathFrom = null;
    this.#reachBar.render(null);
    this.hideSequence();
    this.hidePaths();
    this.hideMatrix();
    this.#sequenceDepth = null;
    this.#perspective = null;
    this.#startNode = ROOT;
    this.#crumbPath = [];
    this.#centreNode = null;
    this.#closeCrumbMenu();
    this.#crumbs.hidden = true;
    this.#minimapBox.hidden = true;
    this.#legend.hidden = true;
    this.hideOutline();
    this.#outlineOpen = new Set();
    this.#outlineFilter = "";
    this.#outlineFocus = null;
    this.#help.hidden = true;
    this.#stack.classList.remove("help-open");
    this.#searchInput.value = "";
    this.#renderSearch();
    this.#canvas.classList.remove("over-node");
  }

  #hoverAt(px: number | null, py: number | null): void {
    const onLabel = px !== null && py !== null && edgeLabelAt(this.#edgeLabels, px, py) !== null;
    const thing =
      px === null || py === null || onLabel ? { node: null, arrow: null } : this.#thingAt(px, py);
    const ix = thing.node;
    if (thing.arrow !== this.#hoveredArrow) {
      this.#hoveredArrow = thing.arrow;
      this.#schedule();
    }
    this.#canvas.classList.toggle("over-node", ix !== null || thing.arrow !== null || onLabel);
    this.#showTooltip(px, py, ix, thing.arrow);
    if (ix === this.#hovered) return;
    this.#hovered = ix;
    this.#schedule();
    this.#emit("node-hover", this.#nodeDetail(ix));
  }

  // ---- Drawing -------------------------------------------------------------

  /** Asks for one redraw on the next animation frame. Several requests give one frame. */
  #schedule(): void {
    if (!this.isConnected || this.#frameHandle !== 0) return;
    this.#frameHandle = requestAnimationFrame(() => {
      this.#frameHandle = 0;
      this.#draw();
    });
  }

  #draw(): void {
    // A running flight needs another frame after this one. When nothing moves, no frame is
    // requested and the element uses no processor time.
    if (this.#advanceFlight()) this.#schedule();

    const ctx = this.#context;
    if (!ctx || !this.#hasSize()) return;
    if (!this.#scene || this.#status !== "ready") {
      ctx.setTransform(this.#dpr, 0, 0, this.#dpr, 0, 0);
      ctx.fillStyle = this.#theme.background;
      ctx.fillRect(0, 0, this.#viewport.width, this.#viewport.height);
      return;
    }
    // Arrows are grouped first, because the focus highlight on the cards depends on them.
    const scene = this.#scene;
    scene.placements.begin(this.#camera, this.#viewport, this.#config.detail);
    groupLinks(scene.index, scene.links, scene.placements, scene.groups, {
      hiddenKinds: this.#hiddenKindFlags,
      drawn: this.#drawnLinks(scene),
      marks: this.#marks?.links,
    });
    // The focus is, in this order: the hovered node, the selected arrow, the question about
    // links, the selected node, the tags and conditions.
    const marks = this.#marks;
    const focus = this.#hovered ?? (this.#selectedLink || this.#reachShown ? null : this.#selected);
    const pair = this.#selectedLink;
    const emphasis =
      focus !== null
        ? emphasisFor(scene.index, scene.groups, focus)
        : pair
          ? emphasisForPair(scene.index, scene.groups, pair.from, pair.to)
          : marks !== null
            ? emphasisForNodes(scene.index, scene.groups, marks.nodes, marks.links !== null)
            : null;
    const frame = {
      index: this.#scene.index,
      layout: this.#scene.layout,
      kinds: this.#scene.kinds,
      camera: this.#camera,
      viewport: this.#viewport,
      dpr: this.#dpr,
      theme: this.#theme,
      detail: this.#config.detail,
      text: this.#config.text,
      selected: this.#selected,
      hovered: this.#hovered,
      cursor: this.#keyboardActive ? this.#cursor : null,
      emphasis,
    };
    // Three layers: the frames of open containers, then the arrows, then the cards. An arrow
    // that passes a card on its way is hidden behind it and does not cover its text.
    drawFrame(ctx, { ...frame, pass: "frames" }, this.#caches);
    drawLinks(
      ctx,
      {
        source: this.#map?.links ?? [],
        links: scene.links,
        groups: scene.groups,
        placements: scene.placements,
        viewport: this.#viewport,
        theme: this.#theme,
        emphasis,
        hoveredGroup: this.#hoveredArrow,
        shapes: this.#arrowShapes,
        style: this.getAttribute("link-style") === "curved" ? "curved" : "orthogonal",
        edgeLabels: this.#edgeLabels,
        hidden: this.#hiddenParts,
        index: scene.index,
        settings: this.#config.arrows,
        centreInset: this.#config.view.centreInset,
        covered: this.#coveredBoxes(),
        symbolShape: (ix) => scene.symbolShapes[ix] ?? null,
        linkStyles: scene.linkStyles,
      },
      this.#caches,
    );
    drawFrame(ctx, { ...frame, pass: "cards" }, this.#caches);
    // The parts of arrows that the cards just covered are shown again, faint and dashed.
    drawHiddenParts(ctx, this.#hiddenParts, this.#theme, this.#config.arrows);
    this.#updateLocation();
    this.#drawMinimap();

    if (this.#movedByReader && !this.#flight) {
      this.#movedByReader = false;
      const view = this.getViewState();
      if (view) this.#emit<ViewChangeDetail>("view-change", { view });
    }
  }
}
