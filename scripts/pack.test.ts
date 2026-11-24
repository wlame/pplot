import { expect, test } from "bun:test";
import { packageVersion } from "./pack";

test("a release tag gives its version", () => {
  expect(packageVersion("v1.2.3")).toBe("1.2.3");
  expect(packageVersion("1.2.3\n")).toBe("1.2.3");
});

test("commits after a tag give a development version of that release", () => {
  expect(packageVersion("v1.2.3-4-gabc1234")).toBe("1.2.3-dev.4-gabc1234");
  expect(packageVersion("v1.2.3-dirty")).toBe("1.2.3-dev.dirty");
});

test("without any tag the commit id gives a development version of 0.0.0", () => {
  expect(packageVersion("abc1234")).toBe("0.0.0-dev.abc1234");
  expect(packageVersion("abc1234-dirty")).toBe("0.0.0-dev.abc1234-dirty");
  expect(packageVersion("")).toBe("0.0.0-dev.unknown");
});
