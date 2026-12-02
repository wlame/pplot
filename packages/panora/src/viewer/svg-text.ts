/**
 * A tiny stand-in for SVG elements that writes SVG text instead of building a DOM.
 *
 * The sequence picture is built through the `SvgNode` interface. In the viewer the nodes
 * are real DOM elements; to save the picture as a file, or to make it without a browser
 * (the `panora sequence` command), they are `SvgText` nodes, and `toString()` gives the
 * markup. Text and attribute values are escaped, so a label from the map can never become
 * markup in the file.
 */

/**
 * What the picture builder needs from an element. A DOM element has all of it.
 *
 * `Child` is the type of the children it takes: a DOM element takes DOM nodes, an `SvgText`
 * takes `SvgText`. The builder works with one type for all its nodes (`T extends SvgNode<T>`).
 */
export interface SvgNode<Child> {
  setAttribute(name: string, value: string): void;
  append(...children: Child[]): void;
  textContent: string | null;
  addEventListener(type: string, listener: (event: Event) => void): void;
}

/** Escapes text for use between tags or inside a double-quoted attribute value. */
export function escapeXml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/** One element of an SVG picture, written as text. */
export class SvgText implements SvgNode<SvgText> {
  readonly #name: string;
  readonly #attributes = new Map<string, string>();
  #children: SvgText[] = [];
  /** Text content set directly. It replaces the children, as in the DOM. */
  #text: string | null = null;

  /** @param name The element name. It comes from code, never from map data. */
  constructor(name: string) {
    this.#name = name;
  }

  setAttribute(name: string, value: string): void {
    this.#attributes.set(name, String(value));
  }

  /** The value of an attribute, or null. */
  getAttribute(name: string): string | null {
    return this.#attributes.get(name) ?? null;
  }

  append(...children: SvgText[]): void {
    this.#children.push(...children);
    this.#text = null;
  }

  /** Puts a child first, before the others. */
  prepend(child: SvgText): void {
    this.#children.unshift(child);
  }

  get textContent(): string | null {
    return this.#text ?? this.#children.map((child) => child.textContent ?? "").join("");
  }

  set textContent(value: string | null) {
    this.#text = value ?? "";
    this.#children = [];
  }

  /** A picture in a file has no behaviour: listeners are not kept. */
  addEventListener(): void {}

  /** The element and everything inside it as SVG markup. */
  toString(): string {
    const attributes = [...this.#attributes]
      .map(([name, value]) => ` ${name}="${escapeXml(value)}"`)
      .join("");
    const inside =
      this.#text !== null ? escapeXml(this.#text) : this.#children.map(String).join("");
    return `<${this.#name}${attributes}>${inside}</${this.#name}>`;
  }
}
