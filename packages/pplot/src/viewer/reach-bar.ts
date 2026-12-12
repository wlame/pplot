/**
 * The reach bar in the toolbar: the question about links that the map is answering.
 *
 * The bar is shown only while there is a question. For a reach it names the item, has a
 * menu for the direction and one for the distance, and says how much the answer holds. For
 * a path it says the two ends and the number of links, or that there is no path. While the
 * reader chooses the other end of a path, it says what to do. A button ends the question.
 * The bar only draws what the owner gives it.
 *
 * Every text from the map is set with `textContent`. Nothing is parsed as markup.
 */
import {
  MAX_REACH_DEPTH,
  REACH_DIRECTION_LABELS,
  REACH_DIRECTIONS,
  type ReachDirection,
} from "../core/reach";

/** What the bar shows. `label` is the name of the item of the question. */
export type ReachBarState =
  | {
      kind: "reach";
      label: string;
      direction: ReachDirection;
      /** The largest number of links, or 0 for any number. */
      depth: number;
      /** How many other items the answer holds, and how many links. */
      items: number;
      links: number;
    }
  | {
      kind: "path";
      label: string;
      /** The name of the item at the other end. */
      toLabel: string;
      links: number;
      /** False when the two items have no path in either direction. */
      found: boolean;
      /** True when the path runs from the other end to the item. */
      reversed: boolean;
    }
  /** The reader is choosing the other end of a path from the item. */
  | { kind: "picking"; label: string };

/** What the bar asks of its owner. */
export interface ReachBarHost {
  setDirection(direction: ReachDirection): void;
  setDepth(depth: number): void;
  /** The reader ended the question. */
  close(): void;
}

/** "1 link", "3 links". */
const count = (number: number, one: string) => `${number} ${one}${number === 1 ? "" : "s"}`;

/** The answer in one sentence, for the bar and for screen readers. */
export function reachSummary(state: ReachBarState): string {
  if (state.kind === "picking") {
    return `Path from ${state.label}: choose the item at the other end, on the map or in the search. Esc cancels.`;
  }
  if (state.kind === "path") {
    if (!state.found) return `No path between ${state.label} and ${state.toLabel}.`;
    const [from, to] = state.reversed ? [state.toLabel, state.label] : [state.label, state.toLabel];
    return `Path from ${from} to ${to}: ${count(state.links, "link")}.`;
  }
  if (state.links === 0) return `${state.label}: no links this way.`;
  return `${state.label}: ${count(state.items, "item")}, ${count(state.links, "link")}.`;
}

export class ReachBar {
  /** The bar. The owner places it. */
  readonly element: HTMLElement;
  readonly #what: HTMLElement;
  readonly #direction: HTMLSelectElement;
  readonly #depth: HTMLSelectElement;
  readonly #count: HTMLElement;

  constructor(host: ReachBarHost) {
    this.element = document.createElement("div");
    this.element.setAttribute("part", "reach");
    this.element.setAttribute("role", "group");
    this.element.setAttribute("aria-label", "What an item reaches, or a path between two items");
    this.element.hidden = true;

    this.#what = document.createElement("span");
    this.#what.className = "what";

    this.#direction = document.createElement("select");
    this.#direction.setAttribute("aria-label", "Which way to follow the links");
    for (const direction of REACH_DIRECTIONS) {
      const option = document.createElement("option");
      option.value = direction;
      option.textContent = REACH_DIRECTION_LABELS[direction];
      this.#direction.append(option);
    }
    this.#direction.addEventListener("change", () =>
      host.setDirection(this.#direction.value as ReachDirection),
    );

    this.#depth = document.createElement("select");
    this.#depth.setAttribute("aria-label", "How many links away");
    for (let depth = 0; depth <= MAX_REACH_DEPTH; depth++) {
      const option = document.createElement("option");
      option.value = String(depth);
      option.textContent = depth === 0 ? "Any distance" : `Up to ${count(depth, "link")}`;
      this.#depth.append(option);
    }
    this.#depth.addEventListener("change", () => host.setDepth(Number(this.#depth.value)));

    this.#count = document.createElement("span");
    this.#count.className = "count";

    const close = document.createElement("button");
    close.type = "button";
    close.textContent = "Clear";
    close.title = "Stop showing this (Esc)";
    close.addEventListener("click", () => host.close());
    this.element.append(this.#what, this.#direction, this.#depth, this.#count, close);
  }

  /** Draws the bar, or hides it with null. */
  render(state: ReachBarState | null): void {
    this.element.hidden = state === null;
    if (!state) return;
    const isReach = state.kind === "reach";
    this.#direction.hidden = !isReach;
    this.#depth.hidden = !isReach;
    this.#count.hidden = !isReach;
    if (state.kind !== "reach") {
      this.#what.textContent = reachSummary(state);
      return;
    }
    this.#what.textContent = state.label;
    this.#direction.value = state.direction;
    this.#depth.value = String(state.depth);
    this.#count.textContent =
      state.links === 0
        ? "no links this way"
        : `${count(state.items, "item")}, ${count(state.links, "link")}`;
  }
}
