/**
 * Importing this module registers the <pplot-map> element.
 * It is separate from the main entry point so that importing the classes has no side effect.
 */
import { PplotMapElement } from "./viewer/element";

const TAG_NAME = "pplot-map";

// The guards make a second import, or an import outside a browser, harmless.
if (globalThis.customElements && !globalThis.customElements.get(TAG_NAME)) {
  globalThis.customElements.define(TAG_NAME, PplotMapElement);
}

// Tells TypeScript that document.createElement("pplot-map") returns this class.
declare global {
  interface HTMLElementTagNameMap {
    "pplot-map": PplotMapElement;
  }
}

export { PplotMapElement };
