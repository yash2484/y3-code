import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  hasUnseenCompletion,
  resolveThreadListStatus,
} from "@t3tools/client-runtime/state/thread-status";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";

import {
  collectNeedsYouItems,
  isOpenThread,
  type NeedsYouKind,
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
    return [{ key: `${key}|finished`, kind: "finished", threadRef, thread, at }];
  });
  return [...stopped, ...finished].toSorted(
    (left, right) => RANK[left.kind] - RANK[right.kind] || left.at - right.at,
  );
}

/** The next waiting thread after the open one, going round to the first. */
export function nextWaitingThread(
  waiting: ReadonlyArray<WaitingThread>,
  openThreadKey: string | null,
): WaitingThread | null {
  const open = waiting.findIndex((item) => scopedThreadKey(item.threadRef) === openThreadKey);
  const next = waiting[(open + 1) % waiting.length];
  return next === undefined || waiting.indexOf(next) === open ? null : next;
}

const WORKING = new Set(["working", "waiting", "preparing"]);

/** Every open thread once: the ones waiting on the user, the ones at work, then the rest. */
export function openThreads(threads: ReadonlyArray<EnvironmentThreadShell>, now: number) {
  const iso = new Date(now).toISOString();
  const waiting = waitingThreads(threads, now);
  const placed = new Set(waiting.map((item) => scopedThreadKey(item.threadRef)));
  const rest = threads
    .filter(
      (thread) =>
        isOpenThread(thread, iso) &&
        // A subagent's work is part of the thread that started it.
        thread.lineage.relationshipToParent !== "subagent" &&
        !placed.has(scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id))),
    )
    .toSorted((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  const isWorking = (thread: EnvironmentThreadShell) =>
    WORKING.has(resolveThreadListStatus(thread));
  return {
    waiting,
    working: rest.filter(isWorking),
    quiet: rest.filter((thread) => !isWorking(thread)),
  };
}
