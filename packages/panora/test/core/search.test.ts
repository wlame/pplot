import { expect, test } from "bun:test";
import { findNodes } from "../../src/core/search";
import { buildIndex } from "../../src/core/tree";
import { n } from "../fixtures";

const index = buildIndex({
  version: 1,
  nodes: [
    n("shop"),
    n("shop/orders", { label: "Order service" }),
    n("shop/orders/Order"),
    n("shop/orders/OrderController"),
    n("shop/reorder", { label: "Reorder job" }),
    n("shop/db", { label: "Database" }),
  ],
});
const ids = (text: string, limit?: number) =>
  findNodes(index, text, limit).map((ix) => index.nodes[ix]!.id);

test("an exact label comes first, then a start, then a part, then the id", () => {
  expect(ids("order")).toEqual([
    "shop/orders/Order", // the label equals the text
    "shop/orders", // the label starts with it ("Order service"), nearer the top
    "shop/orders/OrderController", // the label starts with it, deeper
    "shop/reorder", // the label contains it
  ]);
  // "shop" is in every id, but only the first node's label matches: it comes first.
  expect(ids("shop")[0]).toBe("shop");
  expect(ids("shop")).toHaveLength(6);
});

test("the search ignores case and surrounding spaces, and respects the limit", () => {
  expect(ids("  DATABASE ")).toEqual(["shop/db"]);
  expect(ids("shop", 2)).toHaveLength(2);
});

test("nothing is found for blank text, no match, or a limit of zero", () => {
  expect(ids("")).toEqual([]);
  expect(ids("   ")).toEqual([]);
  expect(ids("zebra")).toEqual([]);
  expect(ids("shop", 0)).toEqual([]);
});
