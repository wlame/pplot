/**
 * Validation of a compiled map. The input is untrusted: it may come from a file written by
 * hand or by another program. Validation never throws and always terminates; it returns a
 * list of problems instead.
 */
import { ARROW_MODES, isArrowMode } from "./arrows";
import { resolveConfig } from "./config";
import { resolveKinds } from "./kinds";
import { flowProblems } from "./layout/lanes";
import { readLinkKinds } from "./link-kinds";
import { readPerspectives } from "./perspectives";
import { checkRules, readRules } from "./rules";
import { STATUS_LABELS, statusOf } from "./status";
import type { CompiledMap, KindDef, MapLink, MapNode, Problem, ValidationResult } from "./types";

/** One segment of an id path: letters, digits, underscore, dot and dash. */
const ID_SEGMENT = /^[A-Za-z0-9_.-]+$/;

/** The only format version this code reads. */
const SUPPORTED_VERSION = 1;

/**
 * True for a plain JSON object (not null, not an array).
 * The `value is Record<...>` return type is a "type guard": after a successful check,
 * TypeScript treats `value` as an object with string keys.
 */
function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fail(code: Problem["code"], message: string): ValidationResult {
  return { ok: false, problems: [{ severity: "error", code, message }] };
}

/** True when every "/"-separated segment of the id is well formed. */
function isWellFormedId(id: unknown): id is string {
  return typeof id === "string" && id.split("/").every((segment) => ID_SEGMENT.test(segment));
}

/** Text used to name a possibly malformed id in a message, shortened so messages stay small. */
function show(id: unknown): string {
  const text = typeof id === "string" ? id : JSON.stringify(id);
  return text !== undefined && text.length > 80 ? `${text.slice(0, 77)}...` : String(text);
}

/**
 * Checks a document and reports every problem found.
 *
 * Errors (the map cannot be used): wrong shape, unsupported version, malformed or duplicate
 * ids, missing parents, parent cycles, ids that do not match their parent's path, links to
 * unknown nodes.
 *
 * Warnings (the map is usable): unknown kinds, bad weights, and links that cannot be drawn
 * because one end contains the other.
 *
 * @example
 *   const result = validateMap(JSON.parse(text));
 *   if (result.ok) show(result.map); else report(result.problems);
 */
export function validateMap(input: unknown): ValidationResult {
  if (!isObject(input)) return fail("bad-shape", "The map must be a JSON object.");
  if (!Array.isArray(input.nodes)) return fail("bad-shape", 'The map must have a "nodes" list.');
  if (input.links !== undefined && !Array.isArray(input.links)) {
    return fail("bad-shape", '"links" must be a list.');
  }
  if (input.kinds !== undefined && !isObject(input.kinds)) {
    return fail("bad-shape", '"kinds" must be an object.');
  }
  if (!input.nodes.every(isObject)) return fail("bad-shape", "Every node must be an object.");
  if (input.links?.some((link: unknown) => !isObject(link))) {
    return fail("bad-shape", "Every link must be an object.");
  }
  if (input.version !== SUPPORTED_VERSION) {
    return fail(
      "unsupported-version",
      `Map version ${show(input.version)} is not supported. Expected ${SUPPORTED_VERSION}.`,
    );
  }

  const nodes = input.nodes as unknown as MapNode[];
  const links = (input.links ?? []) as unknown as MapLink[];
  const problems: Problem[] = [];
  const { kinds, problems: kindProblems } = resolveKinds(input.kinds as Record<string, KindDef>);
  // Settings that cannot be used are reported; the viewer then uses its defaults for them.
  for (const problem of resolveConfig(input.config).problems) {
    problems.push({ severity: "warning", code: "bad-config", message: problem.message });
  }

  // First pass: collect the ids, so that a parent may appear after its child in the list.
  // A Map (not a plain object) keeps ids such as "__proto__" harmless.
  const firstIndexById = new Map<string, number>();
  nodes.forEach((node, i) => {
    if (typeof node.id === "string" && !firstIndexById.has(node.id)) firstIndexById.set(node.id, i);
  });

  nodes.forEach((node, i) => {
    const id = node.id;
    const error = (code: Problem["code"], message: string) =>
      problems.push({ severity: "error", code, message, nodeId: show(id) });
    const warning = (code: Problem["code"], message: string) =>
      problems.push({ severity: "warning", code, message, nodeId: show(id) });

    if (!isWellFormedId(id)) {
      error("bad-id", `Node id ${show(id)} is not valid. Use letters, digits, "_", "." and "-".`);
      return;
    }
    if (firstIndexById.get(id) !== i) {
      error("duplicate-id", `Node id "${id}" is used more than once.`);
      return;
    }
    const parentId = node.parentId;
    if (parentId !== undefined) {
      if (typeof parentId !== "string" || !firstIndexById.has(parentId)) {
        error(
          "missing-parent",
          `Node "${id}" names the parent ${show(parentId)}, which does not exist.`,
        );
      } else if (!id.startsWith(`${parentId}/`) || id.slice(parentId.length + 1).includes("/")) {
        error("id-path-mismatch", `Node id "${id}" must be "${parentId}/" plus one name.`);
      }
    } else if (id.includes("/")) {
      error("id-path-mismatch", `Top-level node id "${id}" must not contain "/".`);
    }
    if (node.weight !== undefined && !(Number.isFinite(node.weight) && node.weight > 0)) {
      warning("bad-weight", `Node "${id}" has an unusable weight. The weight 1 is used.`);
    }
    if (node.status !== undefined && statusOf(node) === null) {
      warning(
        "bad-status",
        `Node "${id}" has the unknown status ${show(node.status)}. Use ${Object.keys(STATUS_LABELS).join(", ")}. It is not shown.`,
      );
    }
    if (node.kind !== undefined && !kinds.has(node.kind)) {
      warning("unknown-kind", `Node "${id}" has the unknown kind ${show(node.kind)}.`);
    }
  });

  problems.push(...findParentCycles(nodes, firstIndexById));

  // A copy of a node (C4 deployment) must name another node that exists, outside itself.
  for (const node of nodes) {
    const target = node.instanceOf;
    if (target === undefined) continue;
    const id = show(node.id);
    const warning = (message: string) =>
      problems.push({ severity: "warning", code: "bad-instance", message, nodeId: id });
    if (typeof target !== "string" || !firstIndexById.has(target)) {
      warning(`Node "${id}" is a copy of the unknown node ${show(target)}.`);
    } else if (target === node.id || contains(target, node.id) || contains(node.id, target)) {
      warning(`Node "${id}" cannot be a copy of itself or of a node around or inside it.`);
    }
  }
  problems.push(...kindProblems);

  links.forEach((link, linkIndex) => {
    for (const end of [link.from, link.to]) {
      if (typeof end !== "string" || !firstIndexById.has(end)) {
        problems.push({
          severity: "error",
          code: "unknown-link-end",
          message: `Link ${linkIndex} refers to the unknown node ${show(end)}.`,
          linkIndex,
        });
        return;
      }
    }
    // A link from a node to itself is a loop; one to a node inside it has no sensible arrow.
    if (link.from !== link.to && (contains(link.from, link.to) || contains(link.to, link.from))) {
      problems.push({
        severity: "warning",
        code: "link-not-drawable",
        message: `Link ${linkIndex} from "${link.from}" to "${link.to}" joins a node with a node inside it. It is not drawn.`,
        linkIndex,
      });
    }
  });

  // In a container whose lanes are the stages of a flow, every link must go forward.
  for (const problem of flowProblems(nodes, links)) {
    const { linkIndex, container, fromLane, toLane } = problem;
    const link = links[linkIndex]!;
    const where =
      fromLane === toLane
        ? `stays in the stage "${fromLane}"`
        : `goes back from the stage "${fromLane}" to "${toLane}"`;
    problems.push({
      severity: "warning",
      code: "flow-backward",
      message: `Link ${linkIndex} from "${link.from}" to "${link.to}" ${where} of "${container}", whose stages flow forward.`,
      linkIndex,
    });
  }

  // Styles of link kinds that cannot be used are reported; the default look is used.
  for (const message of readLinkKinds(input.linkKinds).problems) {
    problems.push({ severity: "warning", code: "bad-link-kind", message });
  }

  // Perspectives that cannot be used are reported; the viewer leaves them out.
  const perspectives = readPerspectives(input.perspectives, (id) => firstIndexById.has(id));
  for (const message of perspectives.problems) {
    problems.push({ severity: "warning", code: "bad-perspective", message });
  }

  // Rules that cannot be used are reported and left out. A link that breaks a rule is a
  // warning here, whatever the severity of the rule: the map is usable, and the reader
  // wants to see the break. The check walks the tree, so it needs a sound one.
  const { rules, problems: ruleProblems } = readRules(input.rules, (id) => firstIndexById.has(id));
  for (const message of ruleProblems) {
    problems.push({ severity: "warning", code: "bad-rule", message });
  }
  if (rules.length > 0 && !problems.some((problem) => problem.severity === "error")) {
    const report = checkRules(nodes, links, rules);
    rules.forEach((rule, position) => {
      const about = rule.description === "" ? "" : `: ${rule.description}`;
      const name = `${rule.required ? "required " : ""}rule "${rule.id}"${about}`;
      // A cycle is one finding, however many links it has.
      if (rule.check.kind === "cycles") {
        for (const cycle of report.cycles.filter((found) => found.rule === position)) {
          const members = cycle.members.map((id) => `"${id}"`).join(", ");
          problems.push({
            severity: "warning",
            code: "rule-broken",
            message: `The children ${members} of "${cycle.container}" lead to each other in a circle. This breaks the ${name}`,
            nodeId: cycle.container,
            ruleId: rule.id,
          });
        }
        return;
      }
      for (const linkIndex of report.broken[position]!) {
        const link = links[linkIndex]!;
        problems.push({
          severity: "warning",
          code: "rule-broken",
          message: `Link ${linkIndex} from "${link.from}" to "${link.to}" breaks the ${name}`,
          linkIndex,
          ruleId: rule.id,
        });
      }
    });
  }

  // An arrow mode that does not exist: the viewer draws all arrows.
  if (input.arrows !== undefined && !isArrowMode(input.arrows)) {
    problems.push({
      severity: "warning",
      code: "bad-arrows",
      message: `"arrows" is ${show(input.arrows)}. Use ${ARROW_MODES.join(", ")}. All arrows are drawn.`,
    });
  }

  if (problems.some((p) => p.severity === "error")) return { ok: false, problems };
  return { ok: true, map: input as unknown as CompiledMap, problems };
}

/** True when `inner` lies inside `outer` according to the id paths. */
function contains(outer: string, inner: string): boolean {
  return inner.startsWith(`${outer}/`);
}

/**
 * Finds nodes whose chain of parents leads back to themselves. Each cycle is reported once,
 * on the first of its nodes in list order. The walk is bounded by the number of nodes, so it
 * always ends.
 */
function findParentCycles(nodes: MapNode[], indexById: Map<string, number>): Problem[] {
  const problems: Problem[] = [];
  // 0 = not visited, 1 = on the chain being walked now, 2 = finished.
  const state = new Uint8Array(nodes.length);
  for (let start = 0; start < nodes.length; start++) {
    if (state[start] !== 0) continue;
    const chain: number[] = [];
    let current: number | undefined = start;
    while (current !== undefined && state[current] === 0) {
      state[current] = 1;
      chain.push(current);
      const parentId: unknown = nodes[current]!.parentId;
      current = typeof parentId === "string" ? indexById.get(parentId) : undefined;
    }
    if (current !== undefined && state[current] === 1) {
      const id = nodes[current]!.id;
      problems.push({
        severity: "error",
        code: "parent-cycle",
        message: `Node "${show(id)}" is its own ancestor.`,
        nodeId: show(id),
      });
    }
    for (const visited of chain) state[visited] = 2;
  }
  return problems;
}
