import { expect, test } from "bun:test";
import { initialsOf, ownerOf, STATUS_LABELS, statusOf } from "../../src/core/status";
import { validateMap } from "../../src/core/validate";
import { n } from "../fixtures";

test("a node has one of four states, and anything else is no status", () => {
  expect(Object.keys(STATUS_LABELS)).toEqual(["ok", "warn", "error", "off"]);
  expect(statusOf(n("a", { status: "warn" }))).toBe("warn");
  expect(statusOf(n("a"))).toBeNull();
  expect(statusOf(n("a", { status: "broken" }))).toBeNull();
  expect(statusOf(n("a", { status: "constructor" }))).toBeNull();
  expect(statusOf(n("a", { status: 5 as unknown as string }))).toBeNull();
});

test("an unknown status is a warning, and the map stays usable", () => {
  const result = validateMap({
    version: 1,
    nodes: [n("a", { status: "ok" }), n("b", { status: "?" })],
  });
  expect(result.ok).toBe(true);
  expect(result.problems.map((p) => p.code)).toEqual(["bad-status"]);
  expect(result.problems[0]!.message).toContain("ok, warn, error, off");
});

test("the initials of an owner are the written ones or come from the name", () => {
  expect(initialsOf({ name: "Orders team" })).toBe("OT");
  expect(initialsOf({ name: "platform" })).toBe("P");
  expect(initialsOf({ name: "data-platform core group" })).toBe("DP");
  expect(initialsOf({ name: "Orders team", initials: " ord " })).toBe("ord");
  expect(initialsOf({ name: "Orders team", initials: "ORDERS" })).toBe("ORD");
  expect(initialsOf({ name: "Orders team", initials: "  " })).toBe("OT");
  expect(initialsOf({ name: "Über élan" })).toBe("ÜÉ");
});

test("an owner needs a name", () => {
  expect(ownerOf(n("a", { owner: { name: "Orders team" } }))).toEqual({ name: "Orders team" });
  expect(ownerOf(n("a"))).toBeNull();
  expect(ownerOf(n("a", { owner: { name: "  " } }))).toBeNull();
  expect(ownerOf(n("a", { owner: "team" as never }))).toBeNull();
  expect(ownerOf(n("a", { owner: null as never }))).toBeNull();
});
