/**
 * Rules: what the links of a map must not do.
 *
 * A map says what a system is. A rule says what it must stay: "only the order service
 * touches the orders tables", "the domain does not use the web layer", "the services do
 * not lead to each other in a circle". The rules are data in the map; this module reads
 * them and finds the links that break them. The compiler and the viewer report those links,
 * and the command line can fail on them.
 *
 * There are three kinds of rule:
 *   - `deny`: no link goes from one set of nodes to another;
 *   - `layers`: no link goes from a layer to a layer that is written before it;
 *   - `cycles`: the children of a container do not lead to each other in a circle.
 *
 * A set of nodes is written as a selector (`RuleSelector`): a kind, a tag, a node, or not
 * some other selector. A node is in the set when it, or a container around it, has the
 * value: a class inside a service is "of kind service" and carries the tags of the service.
 *
 * The check works on the plain lists of a map, like the validation that calls it.
 */
import { groupsInOrderOfUse } from "./matrix";
import { isChosen, normalizeTag, tagsOf } from "./tags";
import type { MapIndex } from "./tree";
import type { MapLink, MapNode, NodeId } from "./types";

/** A selector in its checked form. Null fields are not asked for. */
export interface Selector {
  kinds: string[] | null;
  tags: ReadonlySet<string> | null;
  ids: NodeId[] | null;
  not: Selector | null;
}

/** What a rule checks. A null selector of `deny` stands for every node. */
export type RuleCheck =
  | { kind: "deny"; from: Selector | null; to: Selector | null; linkKinds: string[] | null }
  | { kind: "layers"; layers: Selector[] }
  | { kind: "cycles"; container: NodeId };

/** A rule in its checked form. */
export interface Rule {
  id: string;
  /** The written description, or "". */
  description: string;
  /** True for `severity: error`: the command line fails when the rule is broken. */
  required: boolean;
  /** Only links with both ends inside this node are checked. Null: all links. */
  within: NodeId | null;
  check: RuleCheck;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** A text or a list of texts as a list; null when it is neither, or empty. */
function textList(value: unknown): string[] | null {
  const list = typeof value === "string" ? [value] : value;
  if (!Array.isArray(list) || list.length === 0) return null;
  return list.every((entry) => typeof entry === "string" && entry !== "")
    ? (list as string[])
    : null;
}

/**
 * Reads a written selector.
 *
 * @returns The selector, or the reason why it cannot be used.
 */
function readSelector(written: unknown, hasNode: (id: string) => boolean): Selector | string {
  if (!isRecord(written)) return "a selector must be written as { kind, tag, id or not }";
  const selector: Selector = { kinds: null, tags: null, ids: null, not: null };
  for (const field of ["kind", "tag", "id"] as const) {
    if (written[field] === undefined || written[field] === null) continue;
    const list = textList(written[field]);
    if (!list) return `"${field}" must be a text or a list of texts`;
    if (field === "kind") selector.kinds = list;
    else if (field === "tag") selector.tags = new Set(list.map(normalizeTag));
    else {
      const unknown = list.find((id) => !hasNode(id));
      if (unknown !== undefined) return `the node "${unknown}" does not exist`;
      selector.ids = list;
    }
  }
  if (written.not !== undefined && written.not !== null) {
    const inner = readSelector(written.not, hasNode);
    if (typeof inner === "string") return inner;
    selector.not = inner;
  }
  if (!selector.kinds && !selector.tags && !selector.ids && !selector.not) {
    return "a selector needs one of kind, tag, id and not";
  }
  return selector;
}

/** Reads what a rule checks, or gives the reason why it cannot be used. */
function readCheck(
  def: Record<string, unknown>,
  hasNode: (id: string) => boolean,
): RuleCheck | string {
  const given = (["deny", "layers", "cycles"] as const).filter(
    (field) => def[field] !== undefined && def[field] !== null,
  );
  if (given.length !== 1) return 'it needs exactly one of "deny", "layers" and "cycles"';
  if (given[0] === "cycles") {
    if (typeof def.cycles !== "string" || !hasNode(def.cycles)) {
      return '"cycles" must be the id of a container that exists';
    }
    return { kind: "cycles", container: def.cycles };
  }
  if (given[0] === "layers") {
    if (!Array.isArray(def.layers) || def.layers.length < 2) {
      return '"layers" must be a list of two or more selectors';
    }
    const layers: Selector[] = [];
    for (const written of def.layers) {
      const layer = readSelector(written, hasNode);
      if (typeof layer === "string") return `in "layers", ${layer}`;
      layers.push(layer);
    }
    return { kind: "layers", layers };
  }
  const deny = def.deny;
  if (!isRecord(deny)) return '"deny" must be written as { from, to }';
  const ends: { from: Selector | null; to: Selector | null } = { from: null, to: null };
  for (const end of ["from", "to"] as const) {
    if (deny[end] === undefined || deny[end] === null) continue;
    const selector = readSelector(deny[end], hasNode);
    if (typeof selector === "string") return `in "${end}", ${selector}`;
    ends[end] = selector;
  }
  let linkKinds: string[] | null = null;
  if (deny.link !== undefined && deny.link !== null) {
    linkKinds = textList(deny.link);
    if (!linkKinds) return '"link" must be a link kind or a list of link kinds';
  }
  // A rule without any of the three would forbid every link of the map.
  if (!ends.from && !ends.to && !linkKinds) return '"deny" needs "from", "to" or "link"';
  return { kind: "deny", ...ends, linkKinds };
}

/**
 * Reads the `rules` of a map into checked records. A rule that cannot be used is left out
 * and reported: a rule that is half understood would report the wrong links.
 */
export function readRules(
  written: unknown,
  hasNode: (id: string) => boolean,
): { rules: Rule[]; problems: string[] } {
  const rules: Rule[] = [];
  const problems: string[] = [];
  if (written === undefined || written === null) return { rules, problems };
  if (!Array.isArray(written)) {
    problems.push('"rules" must be a list.');
    return { rules, problems };
  }
  const seen = new Set<string>();
  written.forEach((entry, position) => {
    if (!isRecord(entry) || typeof entry.id !== "string" || entry.id.trim() === "") {
      problems.push(`Rule ${position + 1} needs an "id". It is left out.`);
      return;
    }
    const id = entry.id.trim();
    if (seen.has(id)) {
      problems.push(`The rule "${id}" is written more than once. The first one is used.`);
      return;
    }
    seen.add(id);
    const check = readCheck(entry, hasNode);
    if (typeof check === "string") {
      problems.push(`The rule "${id}" cannot be used: ${check}. It is left out.`);
      return;
    }
    let within: NodeId | null = null;
    if (entry.within !== undefined && entry.within !== null) {
      if (typeof entry.within !== "string" || !hasNode(entry.within)) {
        // Without its limit the rule would check links it was not written for.
        problems.push(
          `The rule "${id}" cannot be used: "within" must be the id of a node that exists. It is left out.`,
        );
        return;
      }
      within = entry.within;
    }
    if (
      entry.severity !== undefined &&
      entry.severity !== "warning" &&
      entry.severity !== "error"
    ) {
      problems.push(
        `"severity" of the rule "${id}" must be "warning" or "error". It is a warning.`,
      );
    }
    rules.push({
      id,
      description: typeof entry.description === "string" ? entry.description : "",
      required: entry.severity === "error",
      within,
      check,
    });
  });
  return { rules, problems };
}

/** A group of children that lead to each other, against a `cycles` rule. */
export interface RuleCycle {
  /** The position of the rule in the list of rules. */
  rule: number;
  container: NodeId;
  /** The children of the group, in their written order. */
  members: NodeId[];
}

/** What breaks the rules of a map. */
export interface RuleReport {
  /** Per rule: the links that break it, as positions in the map's `links` list, ascending. */
  broken: number[][];
  /** The groups found by the `cycles` rules. Their links are in `broken` too. */
  cycles: RuleCycle[];
}

/** True when the node `id` is `outer` or lies inside it. An id is the path of its containers. */
const isInside = (id: NodeId, outer: NodeId) => id === outer || id.startsWith(`${outer}/`);

/**
 * Finds the links that break the rules.
 *
 * @param nodes The nodes of a map whose tree is sound (every parent exists, no cycle).
 */
export function checkRules(
  nodes: readonly MapNode[],
  links: readonly MapLink[],
  rules: readonly Rule[],
): RuleReport {
  const report: RuleReport = { broken: rules.map(() => []), cycles: [] };
  if (rules.length === 0) return report;
  const byId = new Map<NodeId, MapNode>();
  for (const node of nodes) if (!byId.has(node.id)) byId.set(node.id, node);

  /** True when the node or a container around it passes the test. */
  const hasAround = (id: NodeId, test: (node: MapNode) => boolean): boolean => {
    // The step limit ends the walk on a tree that is not sound.
    let node = byId.get(id);
    for (let steps = 0; node && steps <= nodes.length; steps++) {
      if (test(node)) return true;
      node = node.parentId === undefined ? undefined : byId.get(node.parentId);
    }
    return false;
  };
  // A selector is asked about the same nodes for every link: the answers are kept.
  const answers = new Map<Selector, Map<NodeId, boolean>>();
  const matches = (selector: Selector, id: NodeId): boolean => {
    let known = answers.get(selector);
    if (!known) {
      known = new Map();
      answers.set(selector, known);
    }
    let answer = known.get(id);
    if (answer === undefined) {
      const { kinds, tags, ids, not } = selector;
      answer =
        (!kinds ||
          hasAround(id, (node) => typeof node.kind === "string" && kinds.includes(node.kind))) &&
        (!tags || hasAround(id, (node) => tagsOf(node).some((tag) => isChosen(tag, tags)))) &&
        (!ids || ids.some((outer) => isInside(id, outer))) &&
        (!not || !matches(not, id));
      known.set(id, answer);
    }
    return answer;
  };
  /** The position of the first layer that holds the node, or -1. */
  const layerOf = (layers: readonly Selector[], id: NodeId) =>
    layers.findIndex((layer) => matches(layer, id));

  rules.forEach((rule, position) => {
    const broken = report.broken[position]!;
    const inScope = (link: MapLink) =>
      byId.has(link.from) &&
      byId.has(link.to) &&
      (rule.within === null ||
        (isInside(link.from, rule.within) && isInside(link.to, rule.within)));
    const { check } = rule;
    if (check.kind === "cycles") {
      findCycles(nodes, links, check.container, inScope, (members, between) => {
        report.cycles.push({ rule: position, container: check.container, members });
        broken.push(...between);
      });
      broken.sort((a, b) => a - b);
      return;
    }
    links.forEach((link, linkIndex) => {
      if (!inScope(link)) return;
      if (check.kind === "deny") {
        const kindFits =
          !check.linkKinds ||
          (typeof link.kind === "string" && check.linkKinds.includes(link.kind));
        if (
          kindFits &&
          (!check.from || matches(check.from, link.from)) &&
          (!check.to || matches(check.to, link.to))
        ) {
          broken.push(linkIndex);
        }
        return;
      }
      const from = layerOf(check.layers, link.from);
      const to = layerOf(check.layers, link.to);
      // A layer uses the layers written after it. Nodes in no layer are not checked.
      if (from >= 0 && to >= 0 && to < from) broken.push(linkIndex);
    });
  });
  return report;
}

/**
 * Finds the groups of children of a container that lead to each other, and the links
 * between the members of each group.
 */
function findCycles(
  nodes: readonly MapNode[],
  links: readonly MapLink[],
  container: NodeId,
  inScope: (link: MapLink) => boolean,
  found: (members: NodeId[], between: number[]) => void,
): void {
  const children = nodes.filter((node) => node.parentId === container).map((node) => node.id);
  const size = children.length;
  if (size < 2) return;
  /** The child of the container that holds a node, as a position, or -1. */
  const childOf = (id: NodeId) => children.findIndex((child) => isInside(id, child));
  const leads = new Uint8Array(size * size);
  const ends: Array<[from: number, to: number, linkIndex: number]> = [];
  links.forEach((link, linkIndex) => {
    if (!inScope(link)) return;
    const from = childOf(link.from);
    const to = childOf(link.to);
    if (from < 0 || to < 0 || from === to) return;
    leads[from * size + to] = 1;
    ends.push([from, to, linkIndex]);
  });
  const { group, members } = groupsInOrderOfUse(size, (from, to) => leads[from * size + to] === 1);
  members.forEach((positions, number) => {
    if (positions.length < 2) return;
    found(
      positions.map((child) => children[child]!),
      ends
        .filter(([from, to]) => group[from] === number && group[to] === number)
        .map(([, , i]) => i),
    );
  });
}

/** What chosen rules mark: the links that break one of them, and the ends of those links. */
export interface RuleMarks {
  nodes: number[];
  /** One flag per link of the map, 1 when it breaks a chosen rule. Null when none does. */
  links: Uint8Array | null;
}

/** Finds the links that break one of the chosen rules. */
export function marksOfRules(
  index: MapIndex,
  links: readonly MapLink[],
  rules: readonly Rule[],
  report: RuleReport,
  chosen: ReadonlySet<string>,
): RuleMarks {
  const nodes = new Set<number>();
  let flags: Uint8Array | null = null;
  rules.forEach((rule, position) => {
    if (!chosen.has(rule.id)) return;
    for (const linkIndex of report.broken[position]!) {
      flags ??= new Uint8Array(links.length);
      flags[linkIndex] = 1;
      const link = links[linkIndex]!;
      for (const end of [link.from, link.to]) {
        const ix = index.ixById.get(end);
        if (ix !== undefined) nodes.add(ix);
      }
    }
  });
  return { nodes: [...nodes], links: flags };
}

/** What a broken link is told with: the description of the rule, or its id. */
export function ruleText(rule: Rule): string {
  return rule.description === "" ? rule.id : rule.description;
}
