import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { filterSearchableThreads } from "@t3tools/client-runtime/state/thread-search";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Atom from "effect/reactivity/Atom";

const MIN_CHAT_WIDTH = 400;
const MIN_CHAT_HEIGHT = 280;
/** How near an edge, as a share of the pane, a drop splits the pane instead of replacing it. */
const EDGE = 0.35;

/**
 * The thread in each cell of a 2x2 grid: top left, top right, bottom left, bottom right. A thread
 * in two neighbouring cells spans them. Empty when there is no split.
 */
export type SplitCells = readonly ScopedThreadRef[];
export type SplitEdge = "left" | "right" | "top" | "bottom";
export type SplitZone = SplitEdge | "replace";

export interface ThreadSplit {
  readonly capacity: ReturnType<typeof splitCapacity>;
  readonly cells: SplitCells;
}

export interface SplitPane {
  readonly ref: ScopedThreadRef;
  readonly column: number;
  readonly row: number;
  readonly columnSpan: number;
  readonly rowSpan: number;
}

export const splitCellsAtom = Atom.make<SplitCells>([]).pipe(Atom.keepAlive);

export function splitCapacity(width: number, height: number) {
  return {
    columns: width >= 2 * MIN_CHAT_WIDTH ? 2 : 1,
    rows: width >= MIN_CHAT_WIDTH && height >= 2 * MIN_CHAT_HEIGHT ? 2 : 1,
  };
}

const same = (a: ScopedThreadRef, b: ScopedThreadRef) => scopedThreadKey(a) === scopedThreadKey(b);

const indexesOf = (cells: SplitCells, ref: ScopedThreadRef) =>
  cells.flatMap((cell, index) => (same(cell, ref) ? [index] : []));

/** Each thread once, in pane order. */
export const splitMembers = (cells: SplitCells): readonly ScopedThreadRef[] =>
  cells.filter((cell, index) => cells.findIndex((other) => same(cell, other)) === index);

/** Whether the cells show at least two threads and every one fills a rectangle. */
export function areSplitCells(cells: SplitCells): boolean {
  const members = splitMembers(cells);
  return (
    cells.length === 4 &&
    members.length > 1 &&
    members.every((ref) => {
      const [first = 0, second, ...rest] = indexesOf(cells, ref);
      // Cells 0 and 3, and 1 and 2, only touch at a corner.
      return rest.length === 0 && (second === undefined || first + second !== 3);
    })
  );
}

function paneAt(ref: ScopedThreadRef, indexes: readonly number[]): SplitPane {
  const columns = new Set(indexes.map((index) => index % 2));
  const rows = new Set(indexes.map((index) => Math.floor(index / 2)));
  return {
    ref,
    column: Math.min(...columns),
    row: Math.min(...rows),
    columnSpan: columns.size,
    rowSpan: rows.size,
  };
}

const EDGE_CELLS: Record<SplitEdge, readonly number[]> = {
  left: [0, 2],
  right: [1, 3],
  top: [0, 1],
  bottom: [2, 3],
};

/**
 * The open thread is always shown. Opening another member moves the focus without moving a pane,
 * and an unrelated thread is shown alone and leaves the split for the return trip.
 */
export function splitLayout(split: ThreadSplit, main: ScopedThreadRef) {
  const members = splitMembers(split.cells);
  const isMember = members.some((ref) => same(ref, main));
  const peers = isMember ? members.filter((ref) => !same(ref, main)) : [];
  const { columns, rows } = split.capacity;
  const visible = peers.slice(0, columns * rows - 1);
  const shown = members.filter((ref) => same(ref, main) || visible.includes(ref));
  // Two chats that fit one way only take that way until there is room again.
  const halves =
    columns === 2 ? [EDGE_CELLS.left, EDGE_CELLS.right] : [EDGE_CELLS.top, EDGE_CELLS.bottom];
  const panes =
    visible.length === 0
      ? [paneAt(main, [0, 1, 2, 3])]
      : columns === 2 && rows === 2
        ? shown.map((ref) => paneAt(ref, indexesOf(split.cells, ref)))
        : shown.map((ref, index) => paneAt(ref, halves[index] ?? []));
  return { peers, visible, panes, canAdd: peers.length + 1 < columns * rows };
}

function edgesOf(split: ThreadSplit, main: ScopedThreadRef, pane: SplitPane): SplitEdge[] {
  if (!splitLayout(split, main).canAdd) return [];
  const { columns, rows } = split.capacity;
  const edges: SplitEdge[] = [];
  if (columns === 2 && pane.columnSpan === 2) edges.push("left", "right");
  if (rows === 2 && pane.rowSpan === 2) edges.push("top", "bottom");
  return edges;
}

/**
 * The split a drop lands in. A thread that is already shown leaves its pane first, so it can move
 * to an edge its own pane was taking the room of.
 */
function dropBase(
  split: ThreadSplit,
  main: ScopedThreadRef,
  other: ScopedThreadRef,
  target: ScopedThreadRef,
) {
  const { peers } = splitLayout(split, main);
  const isMove = [main, ...peers].some((ref) => same(ref, other));
  return isMove
    ? {
        isMove,
        split: { ...split, cells: removeFromSplit(split.cells, other) },
        main: same(main, other) ? target : main,
      }
    : { isMove, split, main };
}

/** What dropping `other` at `x`, `y` does, both from 0 to 1 across the pane of `target`. */
export function splitZoneAt(
  split: ThreadSplit,
  main: ScopedThreadRef,
  other: ScopedThreadRef,
  target: ScopedThreadRef,
  x: number,
  y: number,
): SplitZone {
  const base = dropBase(split, main, other, target);
  const pane = splitLayout(base.split, base.main).panes.find((entry) => same(entry.ref, target));
  if (!pane) return "replace";
  const distance = { left: x, right: 1 - x, top: y, bottom: 1 - y };
  const [nearest] = edgesOf(base.split, base.main, pane).sort((a, b) => distance[a] - distance[b]);
  return nearest !== undefined && distance[nearest] < EDGE ? nearest : "replace";
}

/**
 * Puts `other` in the pane of `target`, or on one edge of it. A thread that is already in the
 * split moves to the edge, or trades places with the target, so no thread is shown twice.
 */
export function placeInSplit(
  split: ThreadSplit,
  main: ScopedThreadRef,
  other: ScopedThreadRef,
  target: ScopedThreadRef,
  zone: SplitZone,
): SplitCells {
  if (same(other, target)) return split.cells;
  const base = dropBase(split, main, other, target);
  if (zone === "replace") {
    if (splitLayout(split, main).peers.length === 0) return split.cells;
    return split.cells.map((cell) =>
      same(cell, target) ? other : base.isMove && same(cell, other) ? target : cell,
    );
  }
  const { panes, peers } = splitLayout(base.split, base.main);
  const pane = panes.find((entry) => same(entry.ref, target));
  if (!pane || !edgesOf(base.split, base.main, pane).includes(zone)) return split.cells;
  const cells = peers.length > 0 ? base.split.cells : [base.main, base.main, base.main, base.main];
  return cells.map((cell, index) =>
    same(cell, target) && EDGE_CELLS[zone].includes(index) ? other : cell,
  );
}

/** Adds `other` without a chosen place: to the right first, then below the last pane with room. */
export function addToSplit(
  split: ThreadSplit,
  main: ScopedThreadRef,
  other: ScopedThreadRef,
): SplitCells {
  const { panes, peers } = splitLayout(split, main);
  if ([main, ...peers].some((ref) => same(ref, other))) return split.cells;
  for (const pane of [...panes].reverse()) {
    const edges = edgesOf(split, main, pane);
    const edge = (["right", "bottom"] as const).find((candidate) => edges.includes(candidate));
    if (edge) return placeInSplit(split, main, other, pane.ref, edge);
  }
  return split.cells;
}

/** The first four of these threads, in reading order. One thread is no split. */
export function splitCellsOf([a, b, c, d]: readonly ScopedThreadRef[]): SplitCells {
  if (!a || !b) return [];
  return [a, b, d ? (c ?? a) : a, d ?? c ?? b];
}

/** A neighbour that stays a rectangle grows into the closed pane. */
export function removeFromSplit(cells: SplitCells, ref: ScopedThreadRef): SplitCells {
  const removed = indexesOf(cells, ref);
  if (removed.length === 0) return cells;
  for (const beside of [false, true]) {
    const filled = cells.map((cell, index) => {
      if (!removed.includes(index)) return cell;
      const neighbour = beside ? index + 1 - 2 * (index % 2) : (index + 2) % 4;
      return cells[neighbour] ?? cell;
    });
    if (areSplitCells(filled) && indexesOf(filled, ref).length === 0) return filled;
  }
  return [];
}

/** The pane next to `ref` on that side, the one level with it when there are two. */
export function splitNeighbour(
  panes: readonly SplitPane[],
  ref: ScopedThreadRef,
  side: SplitEdge,
): SplitPane | null {
  const from = panes.find((pane) => same(pane.ref, ref));
  if (!from) return null;
  const isRow = side === "left" || side === "right";
  const isForward = side === "right" || side === "bottom";
  const reach = (pane: SplitPane) =>
    isRow ? ([pane.column, pane.columnSpan] as const) : ([pane.row, pane.rowSpan] as const);
  const across = (pane: SplitPane) =>
    isRow ? ([pane.row, pane.rowSpan] as const) : ([pane.column, pane.columnSpan] as const);
  const [start, span] = reach(from);
  const [level, width] = across(from);
  const beside = panes.filter((pane) => {
    const [otherStart, otherSpan] = reach(pane);
    const [otherLevel, otherWidth] = across(pane);
    const touches = isForward ? otherStart === start + span : otherStart + otherSpan === start;
    return touches && otherLevel < level + width && level < otherLevel + otherWidth;
  });
  return beside.find((pane) => across(pane)[0] === level) ?? beside[0] ?? null;
}

/** Shows a pair side by side or one above the other. */
export function arrangePair(cells: SplitCells, stacked: boolean): SplitCells {
  const [first, second, ...rest] = splitMembers(cells);
  if (!first || !second || rest.length > 0) return cells;
  return stacked ? [first, first, second, second] : [first, second, first, second];
}

/**
 * Where the lines between panes are, in percent of the split: the vertical line in the top and
 * bottom row, and the horizontal line in the left and right column.
 */
export interface SplitLines {
  readonly column: readonly [number, number];
  readonly row: readonly [number, number];
}
export type SplitAxis = keyof SplitLines;

export const EVEN_SPLIT_LINES: SplitLines = { column: [50, 50], row: [50, 50] };

const isBent = ([first, second]: readonly [number, number]) => first !== second;

function straightAxes(panes: readonly SplitPane[]) {
  return {
    column: panes.some((pane) => pane.columnSpan === 1 && pane.rowSpan === 2),
    row: panes.some((pane) => pane.rowSpan === 1 && pane.columnSpan === 2),
  };
}

/**
 * The saved lines as these panes can show them. A line beside a pane that spans it is straight,
 * and of four panes only one line can bend: with both bent, panes would overlap.
 */
export function splitLinesFor(panes: readonly SplitPane[], saved: SplitLines): SplitLines {
  const straight = straightAxes(panes);
  const one = ([first]: readonly [number, number]) => [first, first] as const;
  const column = straight.column ? one(saved.column) : saved.column;
  const isOverlap = panes.length === 4 && isBent(column) && isBent(saved.row);
  return { column, row: straight.row || isOverlap ? one(saved.row) : saved.row };
}

/** The parts of a line that move on their own, each as the rows or columns it runs through. */
export function splitLineParts(
  panes: readonly SplitPane[],
  lines: SplitLines,
  axis: SplitAxis,
): readonly (readonly number[])[] {
  const isColumn = axis === "column";
  const through = [0, 1].filter((index) =>
    panes.some((pane) =>
      isColumn
        ? pane.column === 1 && pane.row <= index && index < pane.row + pane.rowSpan
        : pane.row === 1 && pane.column <= index && index < pane.column + pane.columnSpan,
    ),
  );
  if (through.length < 2) return through.length === 0 ? [] : [through];
  const isWhole = straightAxes(panes)[axis] || isBent(lines[isColumn ? "row" : "column"]);
  return isWhole ? [through] : through.map((index) => [index]);
}

export function moveSplitLine(
  lines: SplitLines,
  axis: SplitAxis,
  part: readonly number[],
  share: number,
): SplitLines {
  const [first, second] = lines[axis];
  return {
    ...lines,
    [axis]: [part.includes(0) ? share : first, part.includes(1) ? share : second],
  };
}

export function splitCandidates(
  threads: readonly EnvironmentThreadShell[],
  connected: readonly EnvironmentId[],
  excluded: readonly ScopedThreadRef[],
) {
  const omit = new Set(excluded.map(scopedThreadKey));
  return filterSearchableThreads(threads).filter(
    (thread) =>
      connected.includes(thread.environmentId) &&
      !omit.has(scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id))),
  );
}
