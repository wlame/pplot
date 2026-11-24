/**
 * The sequence of a scenario: who takes part, and which calls happen in which order.
 *
 * A scenario is a set of links with step numbers. On the map they are numbered arrows. This
 * module turns them into the data of a sequence diagram: participants in columns from the
 * left to the right, and one row per step from the top to the bottom.
 */
import type { LinkMarks } from "./links";
import { type MapIndex, ROOT } from "./tree";
import type { MapLink } from "./types";

/** One call of a sequence. */
export interface SequenceStep {
  /** The step number written by the author. Calls that happen together share a number. */
  number: number;
  /** Positions of the two participants in `Sequence.participants`. Equal for a call inside one participant. */
  from: number;
  to: number;
  /** The link behind the step: its position in the map's `links` list. */
  link: number;
}

/** The data of a sequence diagram. */
export interface Sequence {
  /** Node indexes of the participants, in the order they first take part. */
  participants: number[];
  /** The steps in the order of time. */
  steps: SequenceStep[];
  /**
   * The depth of the deepest end of any step (0 for a top-level node). A sequence built with
   * a smaller `maxDepth` shows fewer, larger participants.
   */
  deepest: number;
}

/** The ancestor of `node` at depth `maxDepth`, or `node` itself when it is not deeper. */
function raise(index: MapIndex, node: number, maxDepth: number): number {
  let at = node;
  while (index.depth[at]! > maxDepth && index.parent[at]! !== ROOT) at = index.parent[at]!;
  return at;
}

/**
 * Builds the sequence of the marked links that have a step number.
 *
 * @param maxDepth The deepest level a participant may have. An end that lies deeper is
 *   shown by its ancestor at that level: with 1, a class takes part as its service (when
 *   services are at depth 1). Null shows every end as it is written.
 */
export function buildSequence(
  index: MapIndex,
  links: readonly MapLink[],
  marks: LinkMarks,
  maxDepth: number | null = null,
): Sequence {
  const ordered: Array<{ position: number; from: number; to: number }> = [];
  let deepest = 0;
  links.forEach((link, position) => {
    if (marks.flags[position] !== 1 || !(marks.steps[position]! > 0)) return;
    const from = index.ixById.get(link.from);
    const to = index.ixById.get(link.to);
    if (from === undefined || to === undefined) return;
    deepest = Math.max(deepest, index.depth[from]!, index.depth[to]!);
    ordered.push({ position, from, to });
  });
  // By step number; calls with the same number keep the order in which they were written.
  ordered.sort(
    (a, b) => marks.steps[a.position]! - marks.steps[b.position]! || a.position - b.position,
  );

  const limit = maxDepth === null ? deepest : Math.max(0, Math.min(deepest, maxDepth));
  const participants: number[] = [];
  const columnOf = new Map<number, number>();
  const column = (node: number): number => {
    const shown = raise(index, node, limit);
    let at = columnOf.get(shown);
    if (at === undefined) {
      at = participants.length;
      participants.push(shown);
      columnOf.set(shown, at);
    }
    return at;
  };
  const steps: SequenceStep[] = ordered.map(({ position, from, to }) => ({
    number: marks.steps[position]!,
    // The caller's column is made first, so columns appear in the order of the story.
    from: column(from),
    to: column(to),
    link: position,
  }));
  return { participants, steps, deepest };
}

/**
 * The level at which a sequence opens: the coarsest one that still has at least two
 * participants. For a map of services with classes inside, this is the level of the
 * services. A level with one participant for everything would say nothing.
 */
export function overviewDepth(
  index: MapIndex,
  links: readonly MapLink[],
  marks: LinkMarks,
): number {
  const { deepest } = buildSequence(index, links, marks, null);
  for (let depth = 0; depth < deepest; depth++) {
    if (buildSequence(index, links, marks, depth).participants.length >= 2) return depth;
  }
  return deepest;
}
