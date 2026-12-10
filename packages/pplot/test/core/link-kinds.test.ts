import { expect, test } from "bun:test";
import {
  ASYNC_LINK_STYLE,
  DEFAULT_LINK_STYLE,
  linkStyleOf,
  readLinkKinds,
} from "../../src/core/link-kinds";
import { validateMap } from "../../src/core/validate";
import { n } from "../fixtures";

test("the styles of link kinds are read, and unusable values are reported", () => {
  const { styles, problems } = readLinkKinds({
    publishes: { line: "dashed", head: "open" },
    reads: { line: "dotted" },
    odd: { line: "wavy", head: 3 },
    broken: 5,
  });
  expect(styles.get("publishes")).toEqual({ line: "dashed", head: "open" });
  expect(styles.get("reads")).toEqual({ line: "dotted", head: "filled" });
  expect(styles.get("odd")).toEqual(DEFAULT_LINK_STYLE); // bad values keep the defaults
  expect(styles.has("broken")).toBe(false);
  expect(problems).toHaveLength(3);
  expect(readLinkKinds([1]).problems).toHaveLength(1);
  expect(readLinkKinds(undefined)).toEqual({ styles: new Map(), problems: [] });
});

test("an arrow takes the style of its kind, else the async look for a single message", () => {
  const styles = readLinkKinds({ calls: { head: "none" } }).styles;
  const message = { from: "a", to: "b", async: true };
  expect(linkStyleOf(styles, "calls", message)).toEqual({ line: "solid", head: "none" });
  expect(linkStyleOf(styles, "publishes", message)).toBe(ASYNC_LINK_STYLE);
  expect(linkStyleOf(styles, null, undefined)).toBe(DEFAULT_LINK_STYLE); // mixed kinds
  expect(linkStyleOf(styles, "publishes", { from: "a", to: "b" })).toBe(DEFAULT_LINK_STYLE);
});

test("the validation of a map reports a style that cannot be used", () => {
  const result = validateMap({
    version: 1,
    nodes: [n("a")],
    linkKinds: { publishes: { line: "wavy" } },
  });
  expect(result.ok).toBe(true);
  expect(result.problems.map((p) => p.code)).toEqual(["bad-link-kind"]);
});
