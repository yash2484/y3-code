import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  type EnvironmentThreadShell,
  resolveThreadWorkingStartedAt,
} from "@t3tools/client-runtime/state/models";
import {
  hasUnseenCompletion,
  resolveThreadListStatus,
} from "@t3tools/client-runtime/state/thread-status";
import { hasUnseenRunFailure } from "@t3tools/client-runtime/state/thread-settled";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";

import {
  collectNeedsYouItems,
  isOpenThread,
  type NeedsYouKind,
  plainText,
} from "../needsYouCard/needsYouCard.logic";

export type WaitingKind = NeedsYouKind | "finished";

export interface WaitingThread {
  readonly key: string;
  readonly kind: WaitingKind;
  readonly threadRef: ScopedThreadRef;
  readonly thread: EnvironmentThreadShell;
  readonly at: number;
}

const RANK: Record<WaitingKind, number> = {
  approval: 0,
  question: 0,
  other: 0,
  failed: 1,
  limited: 1,
  finished: 2,
};
/** Whether an agent is stopped until the user answers it. */
const needsAnswer = (kind: WaitingKind) => RANK[kind] === 0;
export const isUrgent = (kind: WaitingKind) => RANK[kind] < 2;

/** Threads that wait on the user: stopped agents first, then errors, then unread results. */
export function waitingThreads(
  threads: ReadonlyArray<EnvironmentThreadShell>,
  now: number,
): ReadonlyArray<WaitingThread> {
  const stopped = collectNeedsYouItems(threads, { since: 0, now });
  const stoppedKeys = new Set(stopped.map((item) => scopedThreadKey(item.threadRef)));
  const iso = new Date(now).toISOString();
  const finished = threads.flatMap((thread): WaitingThread[] => {
    const threadRef = scopeThreadRef(thread.environmentId, thread.id);
    const key = scopedThreadKey(threadRef);
    if (
      stoppedKeys.has(key) ||
      !isOpenThread(thread, iso) ||
      resolveThreadListStatus(thread) !== "ready" ||
      !hasUnseenCompletion(thread)
    ) {
      return [];
    }
    const at = Date.parse(thread.latestRun!.completedAt!);
    return [
      {
        key: `${key}|finished|${thread.latestRun!.runId}`,
        kind: "finished",
        threadRef,
        thread,
        at,
      },
    ];
  });
  return [...stopped, ...finished].toSorted(order);
}

const order = (left: WaitingThread, right: WaitingThread) =>
  RANK[left.kind] - RANK[right.kind] || left.at - right.at || left.key.localeCompare(right.key);

/**
 * The next waiting thread after the open one, going round to the first. `last` is the one this
 * opened before, whose place counts when reading it took it off the list.
 */
export function nextWaitingThread(
  waiting: ReadonlyArray<WaitingThread>,
  openThreadKey: string | null,
  last: WaitingThread | null = null,
): WaitingThread | null {
  const isOpen = (item: WaitingThread) => scopedThreadKey(item.threadRef) === openThreadKey;
  const others = waiting.filter((item) => !isOpen(item));
  const from = waiting.find(isOpen) ?? (last !== null && isOpen(last) ? last : null);
  return (from && others.find((item) => order(item, from) > 0)) ?? others[0] ?? null;
}

/**
 * Removals whose result the user has since read, so marking it unread shows it again. Snoozing the
 * thread, or a cached copy still showing the run at work, does not count as reading it.
 */
export function readRemovals(
  removed: ReadonlyArray<string>,
  threads: ReadonlyArray<EnvironmentThreadShell>,
): ReadonlyArray<string> {
  const readRuns = new Map(
    threads
      .filter(
        (thread) =>
          thread.latestRun?.completedAt != null &&
          !hasUnseenCompletion(thread) &&
          !hasUnseenRunFailure(thread),
      )
      .map((thread) => [
        scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)),
        thread.latestRun!.runId,
      ]),
  );
  return removed.filter((key) => {
    const [threadKey, , runId] = key.split("|");
    return readRuns.get(threadKey!) === runId;
  });
}

// Only a thread with an agent at work reports its lost connection.
const DISCONNECTED = new Set(["connecting", "reconnecting", "offline"]);
const WORKING = new Set(["working", "waiting", "preparing", ...DISCONNECTED]);
export const isDisconnected = (thread: EnvironmentThreadShell) =>
  DISCONNECTED.has(resolveThreadListStatus(thread));

/** An agent at work, or stopped until the user answers it. */
export interface ActiveThread {
  readonly thread: EnvironmentThreadShell;
  readonly waiting: WaitingThread | null;
}

/**
 * What Home lists: agents at work, the ones the user must answer first, and what ended unread,
 * newest first. `waiting` leaves out results the user removed.
 */
export function homeThreads(
  threads: ReadonlyArray<EnvironmentThreadShell>,
  waiting: ReadonlyArray<WaitingThread>,
  now: number,
): { readonly active: ReadonlyArray<ActiveThread>; readonly ended: ReadonlyArray<WaitingThread> } {
  const iso = new Date(now).toISOString();
  const asking = waiting.filter((item) => needsAnswer(item.kind));
  const working = threads
    .filter(
      (thread) =>
        isOpenThread(thread, iso) &&
        // A subagent's work is part of the thread that started it.
        thread.lineage.relationshipToParent !== "subagent" &&
        WORKING.has(resolveThreadListStatus(thread)),
    )
    .toSorted((left, right) => (startedAt(right) ?? "").localeCompare(startedAt(left) ?? ""));
  return {
    active: [
      ...asking.map((item) => ({ thread: item.thread, waiting: item })),
      ...working.map((thread) => ({ thread, waiting: null })),
    ],
    ended: waiting
      .filter((item) => !needsAnswer(item.kind))
      .toSorted((left, right) => right.at - left.at),
  };
}

export const startedAt = (thread: EnvironmentThreadShell) =>
  resolveThreadWorkingStartedAt(thread) ??
  thread.latestRun?.startedAt ??
  thread.latestRun?.requestedAt ??
  null;

/** The run an active thread is on, whose messages say what its agent is doing. */
export const currentRunId = (thread: EnvironmentThreadShell) =>
  thread.runtime?.activeRunId ?? thread.latestRun?.runId ?? null;

export interface HomeStatus {
  readonly tone: "waiting" | "working" | "quiet";
  readonly count: number;
  /** The one thread that needs the user, when it is the only one. */
  readonly only: EnvironmentThreadShell | null;
}

/** What Home's headline says and its background is colored for. */
export function homeStatus(active: ReadonlyArray<ActiveThread>): HomeStatus {
  const waiting = active.filter((item) => item.waiting !== null);
  if (waiting.length > 0) {
    return {
      tone: "waiting",
      count: waiting.length,
      only: waiting.length === 1 ? waiting[0]!.thread : null,
    };
  }
  return { tone: active.length > 0 ? "working" : "quiet", count: active.length, only: null };
}

// About two lines on Home.
const MAX_NOTE_LENGTH = 180;
const sentences = new Intl.Segmenter(undefined, { granularity: "sentence" });

/**
 * An agent's message cut to what fits beside its thread. The end is kept, since agents first say
 * what they found and then what they do next.
 */
export function shortNote(markdown: string): string {
  const lines = plainText(markdown).split("\n");
  const all = lines
    // List items often end without a period, which would run them together on one line.
    .map((line, index) =>
      index < lines.length - 1 && /[\p{L}\p{N})]$/u.test(line) ? `${line}.` : line,
    )
    .flatMap((line) => [...sentences.segment(line.replace(/^•\s*/, ""))])
    .map(({ segment }) => segment.trim())
    .filter((sentence) => sentence !== "");
  let note = all.pop() ?? "";
  while (all.length > 0 && all.at(-1)!.length + 1 + note.length <= MAX_NOTE_LENGTH) {
    note = `${all.pop()!} ${note}`;
  }
  return note;
}

/** The first line of a reply that says something, passing over headings such as "Done". */
export function headline(reply: string): string {
  const lines = reply
    .split("\n")
    .map((line) => line.replace(/^•\s*/, "").trim())
    .filter((line) => line !== "");
  const telling = lines.find((line) => line.split(/\s+/).length >= 4 && !line.endsWith(":"));
  return telling ?? lines[0] ?? "";
}
