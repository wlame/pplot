import { expect, test } from "bun:test";
import {
  ARROW_MODES,
  drawnLinks,
  isArrowMode,
  nextArrowMode,
  processesOf,
} from "../../src/core/arrows";
import { buildLinks } from "../../src/core/links";
import { buildTagTree } from "../../src/core/tags";
import { buildIndex } from "../../src/core/tree";
import type { CompiledMap } from "../../src/core/types";
import { n } from "../fixtures";

/** A service with two classes, a database, and links of two processes. */
function processMap(): CompiledMap {
  return {
    version: 1,
    tags: [{ id: "flow/refund", label: "Refund", description: "Money goes back." }],
    nodes: [n("svc"), n("svc/a"), n("svc/b"), n("db"), n("mail", { tags: ["team/ops"] })],
    links: [
      { from: "svc/a", to: "db", tags: ["flow/checkout"] },
      { from: "svc/b", to: "db", tags: ["flow/refund", "flow/checkout"] },
      { from: "db", to: "mail" },
      { from: "mail", to: "svc/a", tags: ["flow"] },
    ],
  };
}

test("the processes are the tags on links, declared ones first, with their link counts", () => {
  const map = processMap();
  const processes = processesOf(buildTagTree(map), map.links!);
  expect(processes).toEqual([
    // "flow" is carried by a link itself, so it is a process too; it comes before its children.
    { tag: "flow", label: "flow", linkCount: 1 },
    { tag: "flow/refund", label: "Refund", description: "Money goes back.", linkCount: 1 },
    { tag: "flow/checkout", label: "checkout", linkCount: 2 },
  ]);
  // A tag only on nodes is not a process.
  expect(processes.some((process) => process.tag === "team/ops")).toBe(false);
});

test("in the mode all every link is drawn", () => {
  const map = processMap();
  const index = buildIndex(map);
  expect(drawnLinks(index, buildLinks(index, map), "all", null, null)).toBeNull();
});

test("in the mode processes only marked links and the links of the selected item are drawn", () => {
  const map = processMap();
  const index = buildIndex(map);
  const links = buildLinks(index, map);
  const marked = Uint8Array.from([1, 0, 0, 0]);
  expect([...drawnLinks(index, links, "processes", marked, null)!]).toEqual([1, 0, 0, 0]);
  // Nothing chosen: nothing is drawn.
  expect([...drawnLinks(index, links, "processes", null, null)!]).toEqual([0, 0, 0, 0]);
  // A selected container keeps the links of everything inside it.
  const svc = index.ixById.get("svc")!;
  expect([...drawnLinks(index, links, "processes", marked, svc)!]).toEqual([1, 1, 0, 1]);
});

test("in the mode none only the links of the selected item are drawn", () => {
  const map = processMap();
  const index = buildIndex(map);
  const links = buildLinks(index, map);
  const marked = Uint8Array.from([1, 1, 1, 1]);
  expect([...drawnLinks(index, links, "none", marked, null)!]).toEqual([0, 0, 0, 0]);
  const mail = index.ixById.get("mail")!;
  expect([...drawnLinks(index, links, "none", marked, mail)!]).toEqual([0, 0, 1, 1]);
});

test("arrow modes are checked, and the next one comes back to the first", () => {
  expect(ARROW_MODES.map(isArrowMode)).toEqual([true, true, true]);
  expect([undefined, "All", 1, "__proto__"].map(isArrowMode)).toEqual([false, false, false, false]);
  expect(nextArrowMode("all")).toBe("processes");
  expect(nextArrowMode("processes")).toBe("none");
  expect(nextArrowMode("none")).toBe("all");
});
