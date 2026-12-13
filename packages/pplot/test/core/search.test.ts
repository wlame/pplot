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

/** A shop whose items have kinds, tags, owners, states and lanes. */
const described = buildIndex({
  version: 1,
  nodes: [
    n("shop", { kind: "area" }),
    n("shop/api", { kind: "service", label: "Order API", owner: { name: "Orders team" } }),
    n("shop/api/OrderController", { kind: "class", tags: ["layer/web"] }),
    n("shop/pay", {
      kind: "service",
      label: "Payments",
      owner: { name: "Payments team" },
      status: "error",
    }),
    n("shop/db", {
      kind: "Database",
      label: "Orders DB",
      tags: ["team/orders/core"],
      lane: "Storage",
    }),
    n("bank", { kind: "external", status: "ok" }),
  ],
});
const found = (text: string) => findNodes(described, text).map((ix) => described.nodes[ix]!.id);

test("a word name:value asks for a property, and every property must hold", () => {
  expect(found("kind:service")).toEqual(["shop/api", "shop/pay"]);
  expect(found("KIND:database")).toEqual(["shop/db"]);
  // A tag also stands for the tags below it.
  expect(found("tag:team/orders")).toEqual(["shop/db"]);
  expect(found("tag:layer")).toEqual(["shop/api/OrderController"]);
  expect(found("owner:payments")).toEqual(["shop/pay"]);
  expect(found("status:error")).toEqual(["shop/pay"]);
  expect(found("in:shop/api")).toEqual(["shop/api/OrderController"]);
  expect(found("lane:stor")).toEqual(["shop/db"]);
  expect(found("kind:service owner:orders")).toEqual(["shop/api"]);
  expect(found("kind:service status:ok")).toEqual([]);
});

test("the other words are the text, and an unknown name is text too", () => {
  // The text is found among the items that have the property.
  expect(found("order kind:service")).toEqual(["shop/api"]);
  expect(found("in:shop order")).toEqual(["shop/api", "shop/db", "shop/api/OrderController"]);
  // "colour" is no property: the whole word is looked for in the names.
  expect(found("colour:red")).toEqual([]);
  expect(found("kind:")).toEqual([]);
  expect(found("order   api")).toEqual(["shop/api"]);
});
