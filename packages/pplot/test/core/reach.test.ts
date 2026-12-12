import { expect, test } from "bun:test";
import { buildLinks } from "../../src/core/links";
import {
  answerReach,
  isReachDirection,
  marksOfReach,
  pathBetween,
  type ReachQuery,
  reachDepth,
} from "../../src/core/reach";
import { buildIndex } from "../../src/core/tree";
import type { CompiledMap } from "../../src/core/types";
import { n } from "../fixtures";

/**
 * A shop: the web page calls the orders service, which has two parts. One part writes to
 * the database, the other sends to the queue, and a worker reads the queue and calls the
 * bank. A report job reads the database and is linked with nothing else.
 *
 *   web -> orders/api -> db <- report
 *          orders/outbox -> queue -> worker -> bank
 */
function shop(): CompiledMap {
  return {
    version: 1,
    nodes: [
      n("web"),
      n("orders"),
      n("orders/api"),
      n("orders/outbox"),
      n("db"),
      n("queue"),
      n("worker"),
      n("bank"),
      n("report"),
    ],
    links: [
      { from: "web", to: "orders" },
      { from: "orders/api", to: "db" },
      { from: "orders/outbox", to: "queue" },
      { from: "queue", to: "worker" },
      { from: "worker", to: "bank" },
      { from: "report", to: "db" },
    ],
  };
}

function setup(map = shop()) {
  const index = buildIndex(map);
  const links = buildLinks(index, map);
  const ix = (id: string) => index.ixById.get(id)!;
  const ids = (nodes: readonly number[]) => nodes.map((node) => index.nodes[node]!.id).sort();
  const ask = (id: string, extra: Partial<ReachQuery> = {}) =>
    answerReach(index, links, { node: ix(id), direction: "both", depth: 0, to: null, ...extra });
  return { map, index, links, ix, ids, ask };
}

test("answerReach downstream follows the links through everything inside a reached container", () => {
  const { ask, ids } = setup();
  const answer = ask("web", { direction: "downstream" });
  // The link ends at the service, so the walk goes on from both of its parts.
  expect(ids(answer.nodes)).toEqual(["bank", "db", "orders", "queue", "web", "worker"]);
  expect([...answer.links]).toEqual([1, 1, 1, 1, 1, 0]);
  expect(answer.linkCount).toBe(5);
});

test("answerReach upstream finds what leads to the node, not what shares a neighbour", () => {
  const { ask, ids } = setup();
  const answer = ask("db", { direction: "upstream" });
  // The web page calls the whole service, so it leads to the part that writes. The outbox
  // is beside that part in the same service: it does not lead to the database.
  expect(ids(answer.nodes)).toEqual(["db", "orders/api", "report", "web"]);
  expect([...answer.links]).toEqual([1, 1, 0, 0, 0, 1]);
});

test("answerReach counts a link to a container for each part, and keeps the parts apart", () => {
  const { ask, ids } = setup();
  expect(ids(ask("orders/api", { direction: "upstream" }).nodes)).toEqual(["orders/api", "web"]);
  // The links of the other part of the service are not the links of this part.
  expect(ids(ask("orders/api", { direction: "downstream" }).nodes)).toEqual(["db", "orders/api"]);
  // A container stands for its content: the links of its parts are its own.
  expect(ids(ask("orders", { direction: "downstream" }).nodes)).toEqual([
    "bank",
    "db",
    "orders",
    "queue",
    "worker",
  ]);
});

test("answerReach upstream and downstream agree: one finds a node when the other finds it back", () => {
  const { ask, index, ix } = setup();
  const related = (a: number, b: number) => {
    for (let at = a; at !== -1; at = index.parent[at]!) if (at === b) return true;
    for (let at = b; at !== -1; at = index.parent[at]!) if (at === a) return true;
    return false;
  };
  for (const a of ["web", "orders/api", "orders/outbox", "queue", "report"]) {
    for (const b of ["db", "bank", "worker", "orders/api", "queue"]) {
      if (related(ix(a), ix(b))) continue;
      const down = ask(a, { direction: "downstream" }).nodes.some((node) => related(node, ix(b)));
      const up = ask(b, { direction: "upstream" }).nodes.some((node) => related(node, ix(a)));
      expect(`${a} to ${b}: ${up}`).toBe(`${a} to ${b}: ${down}`);
    }
  }
});

test("answerReach both ways joins the two walks and stops at the distance", () => {
  const { ask, ids } = setup();
  expect(ids(ask("queue").nodes)).toEqual(["bank", "orders/outbox", "queue", "web", "worker"]);
  const near = ask("queue", { depth: 1 });
  expect(ids(near.nodes)).toEqual(["orders/outbox", "queue", "worker"]);
  expect(near.linkCount).toBe(2);
});

test("answerReach ends on a cycle and marks the links of the cycle once", () => {
  const map: CompiledMap = {
    version: 1,
    nodes: [n("a"), n("b"), n("c")],
    links: [
      { from: "a", to: "b" },
      { from: "b", to: "c" },
      { from: "c", to: "a" },
      { from: "b", to: "b" },
    ],
  };
  const { ask, ids } = setup(map);
  const answer = ask("a", { direction: "downstream" });
  expect(ids(answer.nodes)).toEqual(["a", "b", "c"]);
  expect(answer.linkCount).toBe(4);
});

test("pathBetween gives the links of the shortest way in order", () => {
  const { index, links, ix } = setup();
  expect(pathBetween(index, links, ix("web"), ix("bank"))).toEqual([0, 2, 3, 4]);
  // A way to a part of a container ends at the container.
  expect(pathBetween(index, links, ix("web"), ix("orders/api"))).toEqual([0]);
  // A way to a container ends at the first part of it that a link reaches.
  expect(pathBetween(index, links, ix("report"), ix("db"))).toEqual([5]);
  expect(pathBetween(index, links, ix("bank"), ix("web"))).toBeNull();
  expect(pathBetween(index, links, ix("orders"), ix("orders/api"))).toBeNull();
});

test("answerReach with a second node gives the path, also against the direction of the links", () => {
  const { ask, ids, ix } = setup();
  const forward = ask("web", { to: ix("worker") });
  expect(forward).toMatchObject({ found: true, reversed: false, order: [0, 2, 3], linkCount: 3 });
  expect(ids(forward.nodes)).toEqual(["orders", "orders/outbox", "queue", "web", "worker"]);
  expect(forward.nodes[0]).toBe(ix("web"));

  const back = ask("worker", { to: ix("web") });
  expect(back).toMatchObject({ found: true, reversed: true, order: [0, 2, 3] });

  const none = ask("report", { to: ix("bank") });
  expect(none).toMatchObject({ found: false, order: null, linkCount: 0 });
  expect(ids(none.nodes)).toEqual(["bank", "report"]);
});

test("marksOfReach marks the links by their place in the map and numbers a path", () => {
  // The second link of the map joins a node with its own part: it is not in the table.
  const map: CompiledMap = {
    version: 1,
    nodes: [n("a"), n("a/x"), n("b"), n("c")],
    links: [
      { from: "a", to: "b" },
      { from: "a", to: "a/x" },
      { from: "b", to: "c" },
    ],
  };
  const { links, ask, ix } = setup(map);
  const path = marksOfReach(links, 3, ask("a", { to: ix("c") }));
  expect([...path.flags]).toEqual([1, 0, 1]);
  expect([...path.steps]).toEqual([1, 0, 2]);
  const plain = marksOfReach(links, 3, ask("b"));
  expect([...plain.flags]).toEqual([1, 0, 1]);
  expect([...plain.steps]).toEqual([0, 0, 0]);
});

test("the direction and the distance are checked values", () => {
  expect(isReachDirection("upstream")).toBe(true);
  expect(isReachDirection("sideways")).toBe(false);
  expect(isReachDirection(undefined)).toBe(false);
  expect(reachDepth(2.7)).toBe(2);
  expect(reachDepth(0)).toBe(0);
  expect(reachDepth(-3)).toBe(0);
  expect(reachDepth(100)).toBe(9);
  expect(reachDepth("2")).toBe(0);
});
