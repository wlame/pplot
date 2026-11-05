/**
 * Importing this module registers the <panora-map> element.
 * It is separate from the main entry point so that importing the classes has no side effect.
 */
import { PanoraMapElement } from "./viewer/element";

const TAG_NAME = "panora-map";

// The guards make a second import, or an import outside a browser, harmless.
if (globalThis.customElements && !globalThis.customElements.get(TAG_NAME)) {
  globalThis.customElements.define(TAG_NAME, PanoraMapElement);
}

// Tells TypeScript that document.createElement("panora-map") returns this class.
declare global {
  interface HTMLElementTagNameMap {
    "panora-map": PanoraMapElement;
  }
}

export { PanoraMapElement };
