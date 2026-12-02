/**
 * Markdown files imported as text (`import guide from "../docs/guide.md" with { type: "text" }`).
 * Bun reads them when the program starts, and the bundler puts them into the bundle, so a
 * built program carries the documents of its own version. (Bun's own types already declare
 * `*.txt`.)
 */
declare module "*.md" {
  const text: string;
  export default text;
}
