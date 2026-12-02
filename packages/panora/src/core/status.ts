/**
 * Indications on a card that say how an item is doing and whose it is.
 *
 * - The status is one of a few fixed states. It is shown as a small coloured dot that can
 *   be read even on a card that is too small for text.
 * - The owner is a name, shown as a chip with its initials.
 *
 * The states are a table. The colour of each state is a theme token, so this module has no
 * colours.
 */
import type { MapNode, Owner } from "./types";

/** The states an item can have. */
export type Status = "ok" | "warn" | "error" | "off";

/** The states with the word that the reader sees and hears for each. */
export const STATUS_LABELS: Readonly<Record<Status, string>> = Object.freeze({
  ok: "OK",
  warn: "Warning",
  error: "Error",
  off: "Off",
});

/** The status of a node, or null when it has none or names an unknown state. */
export function statusOf(node: MapNode): Status | null {
  const written = node.status;
  return typeof written === "string" && Object.hasOwn(STATUS_LABELS, written)
    ? (written as Status)
    : null;
}

/** The longest initials that fit a chip. */
const MAX_INITIALS = 3;

/**
 * The initials for an owner's chip: the written ones, or the first letters of the first two
 * words of the name ("Orders team" gives "OT"). At most three characters.
 */
export function initialsOf(owner: Owner): string {
  const written = typeof owner.initials === "string" ? owner.initials.trim() : "";
  if (written !== "") return [...written].slice(0, MAX_INITIALS).join("");
  const words = owner.name.split(/[\s\-_./]+/).filter((word) => word !== "");
  return words
    .slice(0, 2)
    .map((word) => [...word][0]!.toUpperCase())
    .join("");
}

/** The owner of a node when it is usable (it has a name), else null. */
export function ownerOf(node: MapNode): Owner | null {
  const owner = node.owner;
  if (typeof owner !== "object" || owner === null) return null;
  return typeof owner.name === "string" && owner.name.trim() !== "" ? owner : null;
}
