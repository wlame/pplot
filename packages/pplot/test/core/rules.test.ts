import { expect, test } from "bun:test";
import { checkRules, marksOfRules, readRules, ruleText } from "../../src/core/rules";
import { buildIndex } from "../../src/core/tree";
import type { CompiledMap, RuleDef } from "../../src/core/types";
import { n } from "../fixtures";

/**
 * A shop with two services and a database. Each service has a web layer and a domain
 * layer. The billing service reads a table of the orders service, and the two services
 * call each other.
 */
function shop(): CompiledMap {
  return {
    version: 1,
    nodes: [
      n("shop"),
      n("shop/orders", { kind: "service", tags: ["team/orders"] }),
      n("shop/orders/web", { tags: ["layer/web"] }),
      n("shop/orders/web/page"),
      n("shop/orders/domain", { tags: ["layer/domain/model"] }),
      n("shop/billing", { kind: "service", tags: ["team/billing"] }),
      n("shop/billing/web", { tags: ["layer/web"] }),
      n("shop/billing/domain", { tags: ["layer/domain"] }),
      n("shop/db", { kind: "database" }),
      n("shop/db/orders", { kind: "table" }),
      n("shop/db/invoices", { kind: "table" }),
      n("bank", { kind: "external" }),
    ],
    links: [
      { from: "shop/orders/web/page", to: "shop/orders/domain", kind: "calls" }, // 0
      { from: "shop/orders/domain", to: "shop/db/orders", kind: "writes" }, // 1
      { from: "shop/billing/domain", to: "shop/db/orders", kind: "reads" }, // 2
      { from: "shop/billing/domain", to: "shop/db/invoices", kind: "writes" }, // 3
      { from: "shop/orders/domain", to: "shop/billing", kind: "calls" }, // 4
      { from: "shop/billing/domain", to: "shop/orders/web", kind: "calls" }, // 5
      { from: "shop/billing", to: "bank", kind: "calls" }, // 6
    ],
  };
}

const hasNode = (id: string) => shop().nodes.some((node) => node.id === id);

/** The links that break each of the written rules, by rule id. */
function broken(...defs: RuleDef[]) {
  const map = shop();
  const { rules, problems } = readRules(defs, hasNode);
  expect(problems).toEqual([]);
  const report = checkRules(map.nodes, map.links!, rules);
  return {
    rules,
    report,
    byRule: Object.fromEntries(rules.map((r, i) => [r.id, report.broken[i]])),
  };
}

test("deny finds the links from one set of nodes to another", () => {
  const { byRule } = broken(
    // Only the orders service touches the orders table.
    {
      id: "own-table",
      deny: { from: { not: { id: "shop/orders" } }, to: { id: "shop/db/orders" } },
    },
    // A node inside a service is "of kind service"; a list holds when one value does.
    { id: "no-bank", deny: { from: { kind: ["service", "job"] }, to: { kind: "external" } } },
    // Only the kind of the link.
    { id: "no-writes", deny: { link: "writes" } },
    // Every given field must hold: a service of the billing team.
    {
      id: "billing-reads",
      deny: { from: { kind: "service", tag: "team/billing" }, link: ["reads"] },
    },
    { id: "holds", deny: { from: { kind: "table" } } },
  );
  expect(byRule).toEqual({
    "own-table": [2],
    "no-bank": [6],
    "no-writes": [1, 3],
    "billing-reads": [2],
    holds: [],
  });
});

test("layers finds the links from a layer to a layer written before it", () => {
  const { byRule } = broken(
    // A tag also stands for the tags below it: layer/domain/model is in the domain layer.
    { id: "layers", layers: [{ tag: "layer/web" }, { tag: "layer/domain" }] },
    // The same rule for one service only.
    {
      id: "orders-layers",
      layers: [{ tag: "layer/web" }, { tag: "layer/domain" }],
      within: "shop/orders",
    },
  );
  // The billing domain calls the web layer of the orders service. Links to nodes in no
  // layer (the tables) are not checked.
  expect(byRule).toEqual({ layers: [5], "orders-layers": [] });
});

test("cycles finds the children of a container that lead to each other", () => {
  const { rules, report, byRule } = broken(
    { id: "no-cycles", cycles: "shop", severity: "error" },
    { id: "inside-orders", cycles: "shop/orders" },
  );
  // The two services call each other; the database is used by both and is no member.
  expect(byRule).toEqual({ "no-cycles": [4, 5], "inside-orders": [] });
  expect(report.cycles).toEqual([
    { rule: 0, container: "shop", members: ["shop/orders", "shop/billing"] },
  ]);
  expect(rules.map((rule) => rule.required)).toEqual([true, false]);
});

test("marksOfRules marks the broken links of the chosen rules and their ends", () => {
  const map = shop();
  const index = buildIndex(map);
  const { rules, report } = broken(
    {
      id: "own-table",
      deny: { from: { not: { id: "shop/orders" } }, to: { id: "shop/db/orders" } },
    },
    { id: "no-bank", deny: { to: { kind: "external" } } },
  );
  const marks = marksOfRules(index, map.links!, rules, report, new Set(["own-table"]));
  expect([...marks.links!]).toEqual([0, 0, 1, 0, 0, 0, 0]);
  expect(marks.nodes.map((node) => index.nodes[node]!.id).sort()).toEqual([
    "shop/billing/domain",
    "shop/db/orders",
  ]);
  expect(marksOfRules(index, map.links!, rules, report, new Set(["gone"]))).toEqual({
    nodes: [],
    links: null,
  });
});

test("a rule is told by its description, or by its id", () => {
  const { rules } = readRules(
    [
      { id: "a", description: "No writes.", deny: { link: "writes" } },
      { id: "b", deny: { link: "writes" } },
    ],
    hasNode,
  );
  expect(rules.map(ruleText)).toEqual(["No writes.", "b"]);
});

test("a rule that cannot be used is reported and left out", () => {
  const { rules, problems } = readRules(
    [
      null,
      { description: "no id" },
      { id: "ok", deny: { link: "calls" } },
      { id: "ok", deny: { link: "reads" } },
      { id: "two", deny: { link: "calls" }, cycles: "shop" },
      { id: "none" },
      { id: "empty-deny", deny: {} },
      { id: "bad-deny", deny: "everything" },
      { id: "bad-end", deny: { from: { kind: 5 } } },
      { id: "empty-end", deny: { to: {} } },
      { id: "gone-node", deny: { to: { id: ["shop/db", "nowhere"] } } },
      { id: "bad-not", deny: { from: { not: "x" } } },
      { id: "bad-link", deny: { link: [] } },
      { id: "one-layer", layers: [{ tag: "layer/web" }] },
      { id: "bad-layer", layers: [{ tag: "layer/web" }, "layer/domain"] },
      { id: "bad-cycles", cycles: "nowhere" },
      { id: "bad-within", deny: { link: "calls" }, within: "nowhere" },
      { id: "odd-severity", deny: { link: "calls" }, severity: "fatal" },
    ],
    hasNode,
  );
  expect(rules.map((rule) => rule.id)).toEqual(["ok", "odd-severity"]);
  expect(rules[1]!.required).toBe(false);
  expect(problems).toEqual([
    'Rule 1 needs an "id". It is left out.',
    'Rule 2 needs an "id". It is left out.',
    'The rule "ok" is written more than once. The first one is used.',
    'The rule "two" cannot be used: it needs exactly one of "deny", "layers" and "cycles". It is left out.',
    'The rule "none" cannot be used: it needs exactly one of "deny", "layers" and "cycles". It is left out.',
    'The rule "empty-deny" cannot be used: "deny" needs "from", "to" or "link". It is left out.',
    'The rule "bad-deny" cannot be used: "deny" must be written as { from, to }. It is left out.',
    'The rule "bad-end" cannot be used: in "from", "kind" must be a text or a list of texts. It is left out.',
    'The rule "empty-end" cannot be used: in "to", a selector needs one of kind, tag, id and not. It is left out.',
    'The rule "gone-node" cannot be used: in "to", the node "nowhere" does not exist. It is left out.',
    'The rule "bad-not" cannot be used: in "from", a selector must be written as { kind, tag, id or not }. It is left out.',
    'The rule "bad-link" cannot be used: "link" must be a link kind or a list of link kinds. It is left out.',
    'The rule "one-layer" cannot be used: "layers" must be a list of two or more selectors. It is left out.',
    'The rule "bad-layer" cannot be used: in "layers", a selector must be written as { kind, tag, id or not }. It is left out.',
    'The rule "bad-cycles" cannot be used: "cycles" must be the id of a container that exists. It is left out.',
    'The rule "bad-within" cannot be used: "within" must be the id of a node that exists. It is left out.',
    '"severity" of the rule "odd-severity" must be "warning" or "error". It is a warning.',
  ]);
  expect(readRules(undefined, hasNode)).toEqual({ rules: [], problems: [] });
  expect(readRules("x", hasNode).problems).toEqual(['"rules" must be a list.']);
});

test("without rules nothing is checked, and a link to an unknown node breaks nothing", () => {
  const map = shop();
  expect(checkRules(map.nodes, map.links!, [])).toEqual({ broken: [], cycles: [] });
  const { rules } = readRules([{ id: "no-calls", deny: { link: "calls" } }], hasNode);
  const report = checkRules(map.nodes, [{ from: "shop/orders", to: "gone", kind: "calls" }], rules);
  expect(report.broken).toEqual([[]]);
});
