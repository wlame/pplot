/**
 * The process bar in the toolbar: which arrows the map draws, and which processes are chosen.
 *
 * A menu sets the arrow mode (all arrows, processes only, no arrows). Beside it, one button
 * per process of the map: a click chooses that process alone, a click with Shift adds it to
 * the chosen ones or takes it away. The buttons scroll sideways when there are many, so the
 * toolbar keeps its height. The bar only draws what the owner gives it; the chosen
 * processes are the tags in focus, the same state that the map key shows.
 *
 * Every text from the map is set with `textContent`. Nothing is parsed as markup.
 */
import { ARROW_MODE_LABELS, ARROW_MODES, type ArrowMode, type ProcessInfo } from "../core/arrows";
import { isChosen } from "../core/tags";

/** What the owner gives the bar for one drawing. */
export interface ProcessBarState {
  mode: ArrowMode;
  processes: readonly ProcessInfo[];
  /** The tags in focus. A process is chosen when its tag is one of them or lies below one. */
  chosen: ReadonlySet<string>;
}

/** What the bar asks of its owner. */
export interface ProcessBarHost {
  /** The reader chose an arrow mode. */
  setMode(mode: ArrowMode): void;
  /**
   * The reader pressed a process. `adding` is true with Shift: add it to the chosen
   * processes, or take it away. Without Shift: choose it alone, or clear it when it was
   * the only one.
   */
  choose(tag: string, adding: boolean): void;
}

export class ProcessBar {
  /** The bar. The owner places it. */
  readonly element: HTMLElement;
  readonly #menu: HTMLSelectElement;
  readonly #list: HTMLElement;
  readonly #hint: HTMLElement;

  constructor(host: ProcessBarHost) {
    this.element = document.createElement("div");
    this.element.setAttribute("part", "processes");
    this.element.hidden = true;

    this.#menu = document.createElement("select");
    this.#menu.setAttribute("aria-label", "Which arrows the map draws");
    for (const mode of ARROW_MODES) {
      const option = document.createElement("option");
      option.value = mode;
      option.textContent = ARROW_MODE_LABELS[mode];
      this.#menu.append(option);
    }
    this.#menu.addEventListener("change", () => host.setMode(this.#menu.value as ArrowMode));

    this.#list = document.createElement("div");
    this.#list.className = "list";
    this.#list.setAttribute("role", "group");
    this.#list.setAttribute("aria-label", "Processes. Shift-click to choose more than one.");
    this.#list.addEventListener("click", (event) => {
      const button = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>("button");
      const tag = button?.dataset.tag;
      if (tag !== undefined) host.choose(tag, event.shiftKey);
    });

    this.#hint = document.createElement("span");
    this.#hint.className = "hint";
    this.#hint.textContent = "Choose a process to see its arrows.";
    this.element.append(this.#menu, this.#list, this.#hint);
  }

  /** Draws the menu and the buttons. */
  render(state: ProcessBarState): void {
    this.#menu.value = state.mode;
    // The mode "processes" means nothing on a map without processes.
    const processesOption = [...this.#menu.options].find((o) => o.value === "processes");
    if (processesOption) processesOption.disabled = state.processes.length === 0;

    this.#list.replaceChildren(
      ...state.processes.map((process) => {
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.tag = process.tag;
        button.textContent = process.label;
        button.title = [process.description, `${process.linkCount} links`]
          .filter(Boolean)
          .join(". ");
        button.setAttribute("aria-pressed", String(isChosen(process.tag, state.chosen)));
        return button;
      }),
    );
    this.#list.hidden = state.processes.length === 0;
    const anyChosen = state.processes.some((process) => isChosen(process.tag, state.chosen));
    this.#hint.hidden = state.mode !== "processes" || anyChosen || state.processes.length === 0;
  }
}
