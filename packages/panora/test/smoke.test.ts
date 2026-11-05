import { expect, test } from "bun:test";
import { PACKAGE_NAME } from "../src/index";

test("package entry exports its name", () => {
  expect(PACKAGE_NAME).toBe("panora");
});
