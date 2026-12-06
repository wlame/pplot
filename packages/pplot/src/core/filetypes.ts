/**
 * File types: the short label and the tone of the small file-type chip on a file's card.
 * This is a table. To support another file type, add a row.
 */
import type { MapNode, Tone } from "./types";

/** How one file type is shown. */
export interface FileType {
  /** Two to four letters, drawn on the chip. */
  label: string;
  tone: Tone;
}

const type = (label: string, tone: Tone): FileType => ({ label, tone });

/** File types by extension (lower case, without the dot) or by a name an author gives. */
export const FILE_TYPES: Readonly<Record<string, FileType>> = Object.freeze({
  // Code.
  ts: type("TS", "blue"),
  tsx: type("TSX", "blue"),
  js: type("JS", "amber"),
  jsx: type("JSX", "amber"),
  mjs: type("JS", "amber"),
  py: type("PY", "teal"),
  go: type("GO", "teal"),
  rs: type("RS", "coral"),
  java: type("JAVA", "coral"),
  kt: type("KT", "purple"),
  rb: type("RB", "coral"),
  php: type("PHP", "purple"),
  cs: type("C#", "purple"),
  c: type("C", "blue"),
  h: type("H", "blue"),
  cpp: type("C++", "blue"),
  swift: type("SWFT", "coral"),
  sh: type("SH", "gray"),
  sql: type("SQL", "purple"),
  // Web.
  html: type("HTML", "coral"),
  css: type("CSS", "blue"),
  scss: type("SCSS", "blue"),
  vue: type("VUE", "teal"),
  svelte: type("SVLT", "coral"),
  // Data and configuration.
  json: type("JSON", "amber"),
  yaml: type("YAML", "purple"),
  yml: type("YAML", "purple"),
  toml: type("TOML", "gray"),
  xml: type("XML", "amber"),
  csv: type("CSV", "teal"),
  env: type("ENV", "gray"),
  proto: type("PB", "teal"),
  graphql: type("GQL", "purple"),
  tf: type("TF", "purple"),
  // Documents and other files.
  md: type("MD", "gray"),
  txt: type("TXT", "gray"),
  pdf: type("PDF", "coral"),
  png: type("IMG", "teal"),
  jpg: type("IMG", "teal"),
  svg: type("SVG", "amber"),
  lock: type("LOCK", "gray"),
  dockerfile: type("DOCK", "blue"),
  makefile: type("MAKE", "gray"),
  justfile: type("JUST", "gray"),
});

/**
 * The file type of a node: the one its `icon` field names, otherwise the one of the
 * extension of its label, otherwise the one of a well-known file name ("Dockerfile").
 * Null when none is known.
 */
export function fileTypeOf(node: MapNode): FileType | null {
  const lookup = (name: string): FileType | null => {
    const key = name.toLowerCase();
    // `Object.hasOwn`: the name comes from the map, and "constructor" must not match.
    return Object.hasOwn(FILE_TYPES, key) ? FILE_TYPES[key]! : null;
  };
  if (typeof node.icon === "string" && node.icon !== "") return lookup(node.icon);
  const name = node.label ?? node.id.slice(node.id.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return (dot >= 0 ? lookup(name.slice(dot + 1)) : null) ?? lookup(name);
}
