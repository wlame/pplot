import { expect, test } from "bun:test";
import { buildLinks } from "../../src/core/links";
import { crossingCounts, outlineRows, rowLinks, withAncestors } from "../../src/core/outline";
import { buildIndex } from "../../src/core/tree";
import type { CompiledMap } from "../../src/core/types";
import { n } from "../fixtures";

/** A shop: web outside; api with two classes; db with one table. */
function shop(): CompiledMap {
  return {
    version: 1,
    nodes: [n("web"), n("api"), n("api/Controller"), n("api/Repo"), n("db"), n("db/orders")],
    links: [
      { from: "web", to: "api/Controller" },
      { from: "api/Controller", to: "api/Repo" },
      { from: "api/Repo", to: "db/orders" },
      { from: "api/Repo", to: "db/orders" },
    ],
  };
}

const names = (map: CompiledMap, nodes: number[]) => nodes.map((ix) => map.nodes[ix]!.id);

test("rows follow the tree, and only expanded containers show their children", () => {
  const map = shop();
  const index = buildIndex(map);
  const api = index.ixById.get("api")!;
  const closed = outlineRows(index, new Set());
  expect(
    names(
      map,
      closed.rows.map((r) => r.node),
    ),
  ).toEqual(["web", "api", "db"]);
  expect(closed.rows[1]).toEqual({ node: api, depth: 0, hasChildren: true, expanded: false });
  const open = outlineRows(index, new Set([api]));
  expect(
    names(
      map,
      open.rows.map((r) => r.node),
    ),
  ).toEqual(["web", "api", "api/Controller", "api/Repo", "db"]);
  expect(open.rows[2]!.depth).toBe(1);
  // A long list is cut at the limit, and says so.
  expect(outlineRows(index, new Set([api]), null, 2)).toMatchObject({ truncated: true });
});

test("a filter shows the matches with the path to them, unfolded", () => {
  const map = shop();
  const index = buildIndex(map);
  const keep = withAncestors(index, [index.ixById.get("db/orders")!]);
  const { rows } = outlineRows(index, new Set(), keep);
  expect(
    names(
      map,
      rows.map((r) => r.node),
    ),
  ).toEqual(["db", "db/orders"]);
  expect(rows[0]!.expanded).toBe(true);
});

test("every node counts the links that cross its border, in and out", () => {
  const map = shop();
  const index = buildIndex(map);
  const { incoming, outgoing } = crossingCounts(index, buildLinks(index, map));
  const count = (id: string) => {
    const ix = index.ixById.get(id)!;
    return [incoming[ix], outgoing[ix]];
  };
  expect(count("api")).toEqual([1, 2]); // the link between its two classes stays inside
  expect(count("api/Repo")).toEqual([1, 2]);
  expect(count("db")).toEqual([2, 0]);
  expect(count("web")).toEqual([0, 1]);
});

test("the arcs of a row go to the rows that show the other ends", () => {
  const map = shop();
  const index = buildIndex(map);
  const links = buildLinks(index, map);
  const api = index.ixById.get("api")!;
  // db is folded: its table is shown by the db row.
  const rows = outlineRows(index, new Set([api])).rows.map((r) => r.node);
  const repo = index.ixById.get("api/Repo")!;
  expect(rowLinks(index, links, repo, rows)).toEqual([
    { row: index.ixById.get("api/Controller")!, outgoing: 0, incoming: 1 },
    { row: index.ixById.get("db")!, outgoing: 2, incoming: 0 },
  ]);
  // The arcs of a container leave out the links inside it.
  expect(rowLinks(index, links, api, rows).map((l) => names(map, [l.row])[0])).toEqual([
    "web",
    "db",
  ]);
});
