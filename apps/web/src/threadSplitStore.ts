import { useAtomValue } from "@effect/atom-react";
import { parseScopedThreadKey, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { filterSearchableThreads } from "@t3tools/client-runtime/state/thread-search";
import {
  addToSplit,
  areSplitCells,
  arrangePair,
  EVEN_SPLIT_LINES,
  placeInSplit,
  removeFromSplit,
  splitCapacity,
  splitCellsOf,
  splitCellsAtom,
  splitLayout,
  splitMembers,
  splitZoneAt,
  type SplitCells,
  type SplitLines,
  type SplitPane,
} from "./threadSplit";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Atom from "effect/reactivity/Atom";

import type { ToolCallDiffTarget } from "./diffPanelStore";
import { appAtomRegistry } from "./rpc/atomRegistry";
import { readThreadShell } from "./state/entities";
import { readEnvironment } from "./state/environments";
import { isThreadPoppedOut } from "./threadPopoutStore";

const STORAGE_KEY = "t3code:thread-split:v1";
const SHOWN_STORAGE_KEY = "t3code:thread-split-shown:v1";
const SIZES_STORAGE_KEY = "t3code:thread-split-sizes:v1";

export type SplitSurface = "terminal" | "panel" | "details" | "diff";

/**
 * The terminal drawer, right panel and details exist once, for the active pane. Another pane
 * becomes the active one first, then its chat runs the action.
 */
export type SplitPaneAction =
  | { readonly kind: "surface"; readonly surface: SplitSurface }
  | { readonly kind: "tool-diff"; readonly target: ToolCallDiffTarget }
  | { readonly kind: "shell-command"; readonly command: string };

export interface SplitDrop {
  readonly kind: "open" | "replace" | "move" | "swap";
  /** The split after the drop, and where the dropped thread is in it. */
  readonly cells: SplitCells;
  readonly pane: SplitPane;
  readonly panes: readonly SplitPane[];
  /** The dropped thread, when it takes over from the open one. */
  readonly opens: ScopedThreadRef | null;
}

export const splitCapacityAtom = Atom.make(splitCapacity(0, 0)).pipe(Atom.keepAlive);
const splitLinesAtom = Atom.make(EVEN_SPLIT_LINES).pipe(Atom.keepAlive);
const splitDropAtom = Atom.make<SplitDrop | null>(null).pipe(Atom.keepAlive);
const pendingActionAtom = Atom.make<{
  readonly threadKey: string;
  readonly action: SplitPaneAction;
} | null>(null).pipe(Atom.keepAlive);
const zoomedAtom = Atom.make(false).pipe(Atom.keepAlive);
const roomySplitAtom = Atom.make((get) => ({
  capacity: get(splitCapacityAtom),
  cells: get(splitCellsAtom),
}));
// Zoom is a split with room for one pane: the open thread fills it and the rest wait.
const threadSplitAtom = Atom.make((get) =>
  get(zoomedAtom)
    ? { capacity: splitCapacity(0, 0), cells: get(splitCellsAtom) }
    : get(roomySplitAtom),
);

const shownMainAtom = Atom.make<ScopedThreadRef | null>(null).pipe(Atom.keepAlive);
// A string, so a sidebar row renders again only when its own place changes.
const splitPlaceAtom = Atom.family((threadKey: string) =>
  Atom.make((get) => {
    const main = get(shownMainAtom);
    if (main === null) return null;
    const { panes } = splitLayout(get(threadSplitAtom), main);
    const pane = panes.find((entry) => scopedThreadKey(entry.ref) === threadKey);
    if (!pane || panes.length < 2) return null;
    return `${pane.column}${pane.row}${pane.columnSpan}${pane.rowSpan}`;
  }),
);

const isSameThread = (a: ScopedThreadRef, b: ScopedThreadRef) =>
  scopedThreadKey(a) === scopedThreadKey(b);

const readSplit = () => appAtomRegistry.get(threadSplitAtom);

function restoreCells() {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "null");
    if (!Array.isArray(saved)) return;
    const cells = saved.flatMap((key) =>
      typeof key === "string" ? (parseScopedThreadKey(key) ?? []) : [],
    );
    if (areSplitCells(cells)) appAtomRegistry.set(splitCellsAtom, cells);
  } catch {
    // Unreadable storage starts without a split.
  }
}
restoreCells();

/** The split's thread that was on screen when the app closed. */
let launchThread: ScopedThreadRef | null = null;
try {
  const shown = parseScopedThreadKey(window.localStorage.getItem(SHOWN_STORAGE_KEY) ?? "");
  const cells = appAtomRegistry.get(splitCellsAtom).map(scopedThreadKey);
  if (shown && cells.includes(scopedThreadKey(shown))) launchThread = shown;
} catch {
  // Unreadable storage starts on T3 Code's first page.
}

/** Answers once, so only the start of the app brings the split back. */
export function takeLaunchThread() {
  const taken = launchThread;
  launchThread = null;
  return taken;
}

function saveShownThread(main: ScopedThreadRef | null) {
  try {
    if (main) window.localStorage.setItem(SHOWN_STORAGE_KEY, scopedThreadKey(main));
    else window.localStorage.removeItem(SHOWN_STORAGE_KEY);
  } catch {
    // The next start opens T3 Code's first page.
  }
}

function restoreLines() {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(SIZES_STORAGE_KEY) ?? "null");
    if (typeof saved !== "object" || saved === null) return;
    // Earlier versions saved one number for the whole line.
    const read = (value: unknown): readonly [number, number] | null => {
      const [first, second]: unknown[] = Array.isArray(value) ? value : [value, value];
      const isShare = (share: unknown): share is number =>
        typeof share === "number" && share > 0 && share < 100;
      return isShare(first) && isShare(second) ? [first, second] : null;
    };
    const { column, row } = saved as Record<string, unknown>;
    const lines = { column: read(column), row: read(row) };
    if (lines.column && lines.row)
      appAtomRegistry.set(splitLinesAtom, { column: lines.column, row: lines.row });
  } catch {
    // Unreadable storage starts with even panes.
  }
}
restoreLines();

export function setSplitLines(lines: SplitLines) {
  appAtomRegistry.set(splitLinesAtom, lines);
  try {
    window.localStorage.setItem(SIZES_STORAGE_KEY, JSON.stringify(lines));
  } catch {
    // The sizes still hold until the window reloads.
  }
}

export function useSplitLines() {
  return useAtomValue(splitLinesAtom);
}

function setCells(cells: SplitCells) {
  if (cells.length === 0) appAtomRegistry.set(zoomedAtom, false);
  appAtomRegistry.set(splitCellsAtom, cells);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(cells.map(scopedThreadKey)));
  } catch {
    // The split still works until the window reloads.
  }
}

export function useThreadSplit() {
  return useAtomValue(threadSplitAtom);
}

const splitMembersAtom = Atom.make((get) => splitMembers(get(splitCellsAtom)));

export function useSplitMembers() {
  return useAtomValue(splitMembersAtom);
}

export const isInSplit = (ref: ScopedThreadRef) =>
  appAtomRegistry.get(splitMembersAtom).some((member) => isSameThread(member, ref));

export function useIsInSplit(ref: ScopedThreadRef) {
  return useAtomValue(splitMembersAtom, (members) =>
    members.some((member) => isSameThread(member, ref)),
  );
}

/** Names the thread on screen, so the sidebar can mark the panes around it. */
export function showSplitOf(main: ScopedThreadRef): () => void {
  appAtomRegistry.set(shownMainAtom, main);
  saveShownThread(main);
  return () => {
    if (appAtomRegistry.get(shownMainAtom) !== main) return;
    appAtomRegistry.set(shownMainAtom, null);
    saveShownThread(null);
  };
}

export function readShownSplitThread() {
  return appAtomRegistry.get(shownMainAtom);
}

export function useShownSplitThread() {
  return useAtomValue(shownMainAtom);
}

/** The thread's column, row, column span and row span in the split on screen, else null. */
export function useSplitPlace(threadRef: ScopedThreadRef) {
  return useAtomValue(splitPlaceAtom(scopedThreadKey(threadRef)));
}

export function splitCandidate(other: ScopedThreadRef, fallback = false) {
  const shell = readThreadShell(other);
  return shell === null
    ? fallback
    : shell.deletedAt == null && filterSearchableThreads([shell]).length > 0;
}

const canFillPane = (ref: ScopedThreadRef, fromSearch = false) =>
  splitCandidate(ref, fromSearch) &&
  readEnvironment(ref.environmentId)?.connection.phase === "connected" &&
  !isThreadPoppedOut(ref);

const canShowInPane = (main: ScopedThreadRef, other: ScopedThreadRef, fromSearch: boolean) =>
  canFillPane(other, fromSearch) && !isThreadPoppedOut(main);

/** The threads a split made of these would show, or none when fewer than two can be. */
export const splitMembersOf = (refs: readonly ScopedThreadRef[]) =>
  splitMembers(splitCellsOf(refs.filter((ref) => canFillPane(ref))));

/** Replaces the split. Opening one of its threads then shows as many panes as there is room for. */
export function splitTogether(refs: readonly ScopedThreadRef[]) {
  setZoomed(false);
  setCells(splitCellsOf(refs));
}

export function canOpenSplit(main: ScopedThreadRef, other: ScopedThreadRef) {
  const split = appAtomRegistry.get(roomySplitAtom);
  return addToSplit(split, main, other) !== split.cells && canShowInPane(main, other, false);
}

export function splitWith(main: ScopedThreadRef, other: ScopedThreadRef) {
  setZoomed(false);
  setCells(addToSplit(readSplit(), main, other));
}

export function setZoomed(zoomed: boolean) {
  appAtomRegistry.set(zoomedAtom, zoomed);
}

export function useIsZoomed() {
  return useAtomValue(zoomedAtom);
}

let newThreadJoins = false;
let newThreadReplaces = false;

/** Runs `start`, whose new thread opens beside the open one even without a split. */
export async function startThreadBeside(start: () => Promise<unknown>) {
  newThreadJoins = true;
  try {
    await start();
  } finally {
    newThreadJoins = false;
  }
}

/** Runs `start`, whose new thread takes the active pane instead of getting one of its own. */
export function startThreadInActivePane<Result>(start: () => Result) {
  newThreadReplaces = true;
  try {
    // The place is chosen before `start` waits for anything.
    return start();
  } finally {
    newThreadReplaces = false;
  }
}

/**
 * Call before opening a new thread. In a split it gets a pane of its own, or the active one when
 * there is no room or that one is still an empty new thread; otherwise it opens alone. An empty
 * draft is used again, so one that waits in a split that is not on screen leaves it.
 */
export function placeNewThread(ref: ScopedThreadRef, isActiveEmpty: boolean) {
  const main = appAtomRegistry.get(shownMainAtom);
  if (main !== null && isSameThread(main, ref)) return;
  const split = appAtomRegistry.get(roomySplitAtom);
  const isSplit = main !== null && splitLayout(split, main).peers.length > 0;
  if (main === null || (!isSplit && !newThreadJoins)) return closeSplit(ref);
  setZoomed(false);
  if (isSplit && (isActiveEmpty || newThreadReplaces)) {
    if (isInSplit(ref)) closeSplit(main);
    else showInActivePane(main, ref);
    return;
  }
  const added = addToSplit(split, main, ref);
  if (added !== split.cells) setCells(added);
  else showInActivePane(main, ref);
}

/** Where a drag over the pane of `target` would put `other`; null when it would do nothing. */
export function resolveSplitDrop(
  main: ScopedThreadRef,
  other: ScopedThreadRef,
  target: ScopedThreadRef,
  position: { readonly x: number; readonly y: number },
  fromSearch = false,
): SplitDrop | null {
  const split = readSplit();
  const { peers } = splitLayout(split, main);
  const [mainKey, otherKey, targetKey] = [main, other, target].map(scopedThreadKey);
  if (otherKey === targetKey) return null;
  const isMove = otherKey === mainKey || peers.some((ref) => scopedThreadKey(ref) === otherKey);
  if (!isMove && !canShowInPane(main, other, fromSearch)) return null;
  const zone = splitZoneAt(split, main, other, target, position.x, position.y);
  const cells = placeInSplit(split, main, other, target, zone);
  const opens = !isMove && zone === "replace" && targetKey === mainKey ? other : null;
  const { panes } = splitLayout({ ...split, cells }, opens ?? main);
  const pane = panes.find((entry) => scopedThreadKey(entry.ref) === otherKey);
  const isSame = cells.every((cell, index) => {
    const current = split.cells[index];
    return current !== undefined && scopedThreadKey(cell) === scopedThreadKey(current);
  });
  if (!pane || (isSame && opens === null)) return null;
  const kind = isMove
    ? zone === "replace"
      ? "swap"
      : "move"
    : zone === "replace"
      ? "replace"
      : "open";
  return { kind, cells, pane, panes, opens };
}

export function showSplitDrop(drop: SplitDrop | null) {
  const current = appAtomRegistry.get(splitDropAtom);
  if (
    current === drop ||
    (current &&
      drop &&
      current.kind === drop.kind &&
      current.pane.column === drop.pane.column &&
      current.pane.row === drop.pane.row &&
      current.pane.columnSpan === drop.pane.columnSpan &&
      current.pane.rowSpan === drop.pane.rowSpan)
  )
    return;
  appAtomRegistry.set(splitDropAtom, drop);
}

export function useSplitDrop() {
  return useAtomValue(splitDropAtom);
}

export function applySplitDrop(drop: SplitDrop) {
  setCells(drop.cells);
}

/** Call before opening `next`, so it takes over the active pane instead of leaving the split. */
export function showInActivePane(main: ScopedThreadRef, next: ScopedThreadRef) {
  const split = readSplit();
  const { peers } = splitLayout(split, main);
  const nextKey = scopedThreadKey(next);
  if (peers.length === 0 || peers.some((ref) => scopedThreadKey(ref) === nextKey)) return;
  setCells(placeInSplit(split, main, next, main, "replace"));
}

/** A draft that moves to another machine is another thread; it keeps its pane. */
export function renameInSplit(from: ScopedThreadRef, to: ScopedThreadRef) {
  const { cells } = readSplit();
  const [fromKey, toKey] = [scopedThreadKey(from), scopedThreadKey(to)];
  if (fromKey === toKey || cells.some((cell) => scopedThreadKey(cell) === toKey)) return;
  if (!cells.some((cell) => scopedThreadKey(cell) === fromKey)) return;
  setCells(cells.map((cell) => (scopedThreadKey(cell) === fromKey ? to : cell)));
}

/** Trades the panes of two threads in the split. */
export function swapInSplit(main: ScopedThreadRef, a: ScopedThreadRef, b: ScopedThreadRef) {
  setCells(placeInSplit(readSplit(), main, a, b, "replace"));
}

export function setPairStacked(stacked: boolean) {
  setCells(arrangePair(readSplit().cells, stacked));
}

export function closeSplit(ref: ScopedThreadRef) {
  if (!isInSplit(ref)) return;
  setCells(removeFromSplit(readSplit().cells, ref));
}

/** Undos that found the split changed. One that came first may have to wait for a later one. */
const waitingRestores = new Set<() => boolean>();

/**
 * For a thread that is about to be archived, deleted or discarded: closes its pane once that is
 * done, and names the pane to show instead. Null when it has no pane.
 */
export function planSplitLeave(ref: ScopedThreadRef) {
  if (!isInSplit(ref)) return null;
  let before = appAtomRegistry.get(splitCellsAtom);
  let after: SplitCells | null = null;
  const next = splitMembers(before).find(
    (pane) => !isSameThread(pane, ref) && splitCandidate(pane, true),
  );
  const restore = () => {
    if (after === null || appAtomRegistry.get(splitCellsAtom) !== after) return false;
    setCells(before);
    return true;
  };
  return {
    next,
    leave() {
      waitingRestores.clear();
      const current = appAtomRegistry.get(splitCellsAtom);
      if (isInSplit(ref)) {
        before = current;
        closeSplit(ref);
        after = appAtomRegistry.get(splitCellsAtom);
        return;
      }
      // The page of a thread that is gone can have closed the pane first.
      const expected = removeFromSplit(before, ref);
      const isOnlyChange =
        expected.length === current.length &&
        expected.every((cell, index) => isSameThread(cell, current[index]!));
      after = isOnlyChange ? current : null;
    },
    /** Undo: gives the pane back, unless the split has changed since. */
    restore() {
      if (!restore()) return void waitingRestores.add(restore);
      // Each pane given back can be the one that another undo waits for.
      for (;;) {
        const restored = [...waitingRestores].find((waiting) => waiting());
        if (!restored) return;
        waitingRestores.delete(restored);
      }
    },
  };
}

let paneAfterDraft: {
  readonly draftId: string;
  readonly next: ScopedThreadRef | undefined;
} | null = null;

/** Names the pane that the page of a discarded draft goes on with. */
export function setPaneAfterDraft(draftId: string, next: ScopedThreadRef | undefined) {
  paneAfterDraft = { draftId, next };
}

export function forgetPaneAfterDraft() {
  paneAfterDraft = null;
}

export const readPaneAfterDraft = (draftId: string) =>
  paneAfterDraft?.draftId === draftId ? paneAfterDraft.next : undefined;

export function exitSplit() {
  setCells([]);
}

export function requestSplitPaneAction(threadRef: ScopedThreadRef, action: SplitPaneAction) {
  appAtomRegistry.set(pendingActionAtom, { threadKey: scopedThreadKey(threadRef), action });
}

export function usePendingSplitPaneAction() {
  return useAtomValue(pendingActionAtom);
}

export function clearPendingSplitPaneAction() {
  appAtomRegistry.set(pendingActionAtom, null);
}
