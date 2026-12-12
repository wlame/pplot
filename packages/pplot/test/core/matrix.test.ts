import { expect, test } from "bun:test";
import { buildLinks } from "../../src/core/links";
import { dependencyMatrix, matrixContainerOf } from "../../src/core/matrix";
import { buildIndex } from "../../src/core/tree";
import type { CompiledMap } from "../../src/core/types";
import { n } from "../fixtures";

/**
 * A system with four parts, written in an order that is not the order of use: the store
 * first, then the page. The api and the worker lead to each other. A client outside the
 * system calls the page, and the worker calls a bank outside.
 */
function system(): CompiledMap {
  return {
    version: 1,
    nodes: [
      n("s"),
      n("s/store"),
      n("s/web"),
      n("s/api"),
      n("s/api/routes"),
      n("s/api/model"),
      n("s/worker"),
      n("client"),
      n("bank"),
    ],
    links: [
      { from: "s/web", to: "s/api" },
      { from: "s/web", to: "s/api/routes" },
      { from: "s/api/model", to: "s/store" },
      { from: "s/api", to: "s/worker" },
      { from: "s/worker", to: "s/api/model" },
      { from: "s/worker", to: "s/store" },
      { from: "s/api/routes", to: "s/api/model" },
      { from: "client", to: "s/web" },
      { from: "s/worker", to: "bank" },
      { from: "client", to: "bank" },
    ],
  };
}

function setup(map = system()) {
  const index = buildIndex(map);
  const links = buildLinks(index, map);
  const ix = (id: string) => index.ixById.get(id)!;
  const model = dependencyMatrix(index, links, ix("s"));
  const ids = (nodes: readonly number[]) => nodes.map((node) => index.nodes[node]!.id);
  return { index, links, ix, model, ids };
}

test("the rows are in the order of use, and a link counts for the children around its ends", () => {
  const { model, ids } = setup();
  // The page uses the api, the api and the worker use each other, all use the store.
  expect(ids(model!.items)).toEqual(["s/web", "s/api", "s/worker", "s/store"]);
  const row = (r: number) => [...model!.counts.slice(r * 4, r * 4 + 4)];
  expect(row(0)).toEqual([0, 2, 0, 0]);
  // On the diagonal: the link inside the api.
  expect(row(1)).toEqual([0, 1, 1, 1]);
  expect(row(2)).toEqual([0, 1, 0, 1]);
  expect(row(3)).toEqual([0, 0, 0, 0]);
  expect(model!.links.get(1)).toEqual([0, 1]);
  expect(model!.between).toBe(6);
});

test("the cells between items that lead to each other are marked, and no others", () => {
  const { model } = setup();
  const marked = [...model!.cyclic].flatMap((flag, cell) => (flag ? [cell] : []));
  // api to worker (row 1, column 2) and worker to api (row 2, column 1).
  expect(marked).toEqual([6, 9]);
  expect(model!.cycles).toBe(1);
});

test("the links that cross the border of the container are counted per item", () => {
  const { model } = setup();
  expect([...model!.fromOutside]).toEqual([1, 0, 0, 0]);
  expect([...model!.toOutside]).toEqual([0, 0, 1, 0]);
});

test("without a cycle every link lies above the diagonal, and free items keep their written order", () => {
  const map: CompiledMap = {
    version: 1,
    nodes: [n("s"), n("s/c"), n("s/b"), n("s/lone"), n("s/a")],
    links: [
      { from: "s/a", to: "s/b" },
      { from: "s/b", to: "s/c" },
      { from: "s/a", to: "s/c" },
    ],
  };
  const { model, ids } = setup(map);
  expect(ids(model!.items)).toEqual(["s/lone", "s/a", "s/b", "s/c"]);
  const size = model!.items.length;
  model!.counts.forEach((count, cell) => {
    if (count > 0) expect(Math.floor(cell / size)).toBeLessThan(cell % size);
  });
  expect(model!.cycles).toBe(0);
  expect([...model!.cyclic].some((flag) => flag === 1)).toBe(false);
});

test("a container without links between its children has no matrix", () => {
  const { index, links, ix } = setup();
  // The api has two children with one link: a matrix. The store has no children.
  expect(dependencyMatrix(index, links, ix("s/api"))!.between).toBe(1);
  expect(dependencyMatrix(index, links, ix("s/store"))).toBeNull();
  expect(dependencyMatrix(index, links, -1)).toBeNull();
  const lonely: CompiledMap = {
    version: 1,
    nodes: [n("s"), n("s/a"), n("s/b"), n("out")],
    links: [
      { from: "s/a", to: "out" },
      { from: "s/a", to: "s/a" },
    ],
  };
  const other = setup(lonely);
  expect(other.model).toBeNull();
});

test("matrixContainerOf finds the nearest container whose children are linked", () => {
  const { index, links, ix } = setup();
  expect(matrixContainerOf(index, links, ix("s/api/model"))).toBe(ix("s/api"));
  expect(matrixContainerOf(index, links, ix("s/worker"))).toBe(ix("s"));
  expect(matrixContainerOf(index, links, ix("s"))).toBe(ix("s"));
  expect(matrixContainerOf(index, links, ix("client"))).toBeNull();
});
