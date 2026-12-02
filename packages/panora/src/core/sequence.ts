/**
 * The sequence of a scenario: who takes part, and which calls happen in which order.
 *
 * A scenario is a set of links with step numbers. On the map they are numbered arrows. This
 * module turns them into the data of a sequence diagram: participants in columns from the
 * left to the right, and one row per call or return from the top to the bottom.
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
  /** True for a call whose caller does not wait: a message to a queue, an event. */
  async: boolean;
  /** What comes back to the caller. "" is a return without a caption. Null: no return is shown. */
  returns: string | null;
}

/** One row of the diagram: a call, or the return of an earlier call. */
export interface SequenceRow {
  /** Position of the call in `Sequence.steps`. */
  step: number;
  isReturn: boolean;
}

/** Participants that belong together: neighbouring columns with a box around them. */
export interface SequenceGroup {
  /** The node that contains them, for example their service. */
  node: number;
  /** The first and the last column of the group. */
  first: number;
  last: number;
}

/**
 * The time a participant is busy with a call: an activation bar on its lifeline. It runs
 * from the row of the call to the row of its return, or to the last call it makes itself.
 */
export interface SequenceActivation {
  column: number;
  /** The first and the last row it covers, as positions in `Sequence.rows`. */
  firstRow: number;
  lastRow: number;
  /** 0 for a bar on the lifeline itself; 1 and more for a bar inside another bar of the column. */
  depth: number;
}

/** The data of a sequence diagram. */
export interface Sequence {
  /**
   * Node indexes of the participants, from the left to the right: in the order they first
   * take part, with the members of a group next to each other.
   */
  participants: number[];
  /** The calls in the order of time. */
  steps: SequenceStep[];
  /** The rows from the top to the bottom: every call, and the returns where they happen. */
  rows: SequenceRow[];
  groups: SequenceGroup[];
  /** The activation bars, outer bars before the bars inside them. */
  activations: SequenceActivation[];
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

/** The marked links with a step number, in the order of time, and the depth of their deepest end. */
function orderedCalls(index: MapIndex, links: readonly MapLink[], marks: LinkMarks) {
  const calls: Array<{ position: number; from: number; to: number }> = [];
  let deepest = 0;
  links.forEach((link, position) => {
    if (marks.flags[position] !== 1 || !(marks.steps[position]! > 0)) return;
    const from = index.ixById.get(link.from);
    const to = index.ixById.get(link.to);
    if (from === undefined || to === undefined) return;
    deepest = Math.max(deepest, index.depth[from]!, index.depth[to]!);
    calls.push({ position, from, to });
  });
  // By step number; calls with the same number keep the order in which they were written.
  calls.sort(
    (a, b) => marks.steps[a.position]! - marks.steps[b.position]! || a.position - b.position,
  );
  return { calls, deepest };
}

/**
 * The last call of the work that a call starts: the position in `steps` after which the
 * callee is done.
 *
 * A callee's work is the run of calls that directly follow and that start from it, or from
 * something it called and waits for. A call that does not wait (`async`) is part of the
 * caller's work, but what its target does afterwards is not. The first call that starts
 * from somewhere else ends the run.
 */
function workEnd(steps: readonly SequenceStep[], position: number): number {
  const busy = new Set<number>([steps[position]!.to]);
  let last = position;
  while (last + 1 < steps.length && busy.has(steps[last + 1]!.from)) {
    last++;
    if (!steps[last]!.async) busy.add(steps[last]!.to);
  }
  return last;
}

/**
 * Decides where each return goes: directly after the last call of the callee's work.
 *
 * @returns The rows: every call in order, each followed by the returns that happen after it.
 *   When several calls end at the same place, the innermost returns first.
 */
function placeReturns(steps: readonly SequenceStep[]): SequenceRow[] {
  /** For every call position, the calls whose return comes directly after it. */
  const returnsAfter = new Map<number, number[]>();
  steps.forEach((step, position) => {
    // A call inside one participant has nowhere to return to.
    if (step.returns === null || step.from === step.to) return;
    const last = workEnd(steps, position);
    const list = returnsAfter.get(last);
    if (list) list.push(position);
    else returnsAfter.set(last, [position]);
  });
  const rows: SequenceRow[] = [];
  steps.forEach((_, position) => {
    rows.push({ step: position, isReturn: false });
    // A later call is nested deeper, so it returns before an earlier one.
    for (const call of (returnsAfter.get(position) ?? []).reverse()) {
      rows.push({ step: call, isReturn: true });
    }
  });
  return rows;
}

/**
 * The activation bars: one per call between two participants, on the callee's lifeline.
 *
 * A bar ends at the return of the call; without a return, at the row of the last call of
 * the callee's work (`workEnd`), so a call with no work of its own gets a bar of one row.
 * A bar that starts while another bar of the same column is open lies inside it, one step
 * deeper. A call inside one participant gets no bar of its own: the same rule would spread
 * it over everything its participant does afterwards.
 */
function placeActivations(
  steps: readonly SequenceStep[],
  rows: readonly SequenceRow[],
): SequenceActivation[] {
  const callRow: number[] = [];
  const returnRow: number[] = [];
  rows.forEach((row, position) => {
    (row.isReturn ? returnRow : callRow)[row.step] = position;
  });
  const bars: SequenceActivation[] = [];
  steps.forEach((step, position) => {
    if (step.from === step.to) return;
    const lastRow = returnRow[position] ?? callRow[workEnd(steps, position)]!;
    bars.push({ column: step.to, firstRow: callRow[position]!, lastRow, depth: 0 });
  });
  // Outer bars first: by start, and of two bars with the same start the longer one.
  bars.sort((a, b) => a.firstRow - b.firstRow || b.lastRow - a.lastRow);
  bars.forEach((bar, position) => {
    // The bars of the same column that are still open where this one starts.
    const open = bars
      .slice(0, position)
      .filter(
        (other) =>
          other.column === bar.column &&
          other.firstRow <= bar.firstRow &&
          other.lastRow >= bar.firstRow,
      );
    bar.depth = open.length === 0 ? 0 : Math.max(...open.map((other) => other.depth)) + 1;
  });
  return bars;
}

/**
 * Builds the sequence of the marked links that have a step number.
 *
 * @param maxDepth The deepest level a participant may have. An end that lies deeper is
 *   shown by its ancestor at that level: with 1, a class takes part as its service (when
 *   services are at depth 1). Null shows every end as it is written.
 * @param groupDepth When given, participants that lie deeper than this level are grouped
 *   by their ancestor at this level, and the members of a group become neighbours. Use the
 *   overview level (`overviewDepth`): classes are then grouped by their service.
 */
export function buildSequence(
  index: MapIndex,
  links: readonly MapLink[],
  marks: LinkMarks,
  maxDepth: number | null = null,
  groupDepth: number | null = null,
): Sequence {
  const { calls, deepest } = orderedCalls(index, links, marks);
  const limit = maxDepth === null ? deepest : Math.max(0, Math.min(deepest, maxDepth));
  const grouping = groupDepth !== null && groupDepth >= 0 && limit > groupDepth;

  // The participants in the order they first take part, each under the key of its group.
  // Without grouping every participant is its own group, so the order stays as it is.
  const membersOf = new Map<number, number[]>();
  const seen = new Set<number>();
  for (const { from, to } of calls) {
    // The caller comes first, so columns appear in the order of the story.
    for (const end of [from, to]) {
      const shown = raise(index, end, limit);
      if (seen.has(shown)) continue;
      seen.add(shown);
      const key = grouping ? raise(index, shown, groupDepth) : shown;
      const members = membersOf.get(key);
      if (members) members.push(shown);
      else membersOf.set(key, [shown]);
    }
  }
  // A Map keeps the order in which its keys were added: groups by their first use.
  const participants: number[] = [];
  const groups: SequenceGroup[] = [];
  for (const [key, members] of membersOf) {
    const first = participants.length;
    participants.push(...members);
    // A box is drawn around several members, and around one member that is not the
    // container itself. A participant that stands for itself needs no box.
    if (grouping && (members.length > 1 || members[0] !== key)) {
      groups.push({ node: key, first, last: participants.length - 1 });
    }
  }
  const columnOf = new Map(participants.map((node, column) => [node, column] as const));

  const steps: SequenceStep[] = calls.map(({ position, from, to }) => {
    const link = links[position]!;
    return {
      number: marks.steps[position]!,
      from: columnOf.get(raise(index, from, limit))!,
      to: columnOf.get(raise(index, to, limit))!,
      link: position,
      async: link.async === true,
      returns: typeof link.returns === "string" ? link.returns : null,
    };
  });
  const rows = placeReturns(steps);
  return { participants, steps, rows, groups, activations: placeActivations(steps, rows), deepest };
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
  const { deepest } = orderedCalls(index, links, marks);
  for (let depth = 0; depth < deepest; depth++) {
    if (buildSequence(index, links, marks, depth).participants.length >= 2) return depth;
  }
  return deepest;
}
