import { expect, test } from "bun:test";
import { FILE_TYPES, fileTypeOf } from "../../src/core/filetypes";
import { n } from "../fixtures";

test("the file type comes from the extension of the label or the id", () => {
  expect(fileTypeOf(n("src/app.ts"))).toEqual({ label: "TS", tone: "blue" });
  expect(fileTypeOf(n("src/x", { label: "Schema.SQL" }))!.label).toBe("SQL");
  expect(fileTypeOf(n("docs/README.md"))!.label).toBe("MD");
});

test("a well-known file name without an extension is recognised", () => {
  expect(fileTypeOf(n("Dockerfile"))!.label).toBe("DOCK");
  expect(fileTypeOf(n("ops/justfile"))!.label).toBe("JUST");
});

test("the icon field wins, and unknown types give nothing", () => {
  expect(fileTypeOf(n("notes.txt", { icon: "py" }))!.label).toBe("PY");
  expect(fileTypeOf(n("notes.txt", { icon: "nothing" }))).toBeNull();
  expect(fileTypeOf(n("archive.xyz"))).toBeNull();
  expect(fileTypeOf(n("constructor"))).toBeNull();
  expect(fileTypeOf(n("a.constructor"))).toBeNull();
});

test("every chip label is short enough for a chip", () => {
  for (const type of Object.values(FILE_TYPES)) expect(type.label.length).toBeLessThanOrEqual(4);
});
