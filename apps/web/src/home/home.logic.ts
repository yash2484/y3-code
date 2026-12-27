import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell, ThreadStructure } from "@t3tools/client-runtime/state/models";
import {
  hasUnseenCompletion,
  resolveThreadListStatus,
} from "@t3tools/client-runtime/state/thread-status";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";

import {
  collectNeedsYouItems,
  isOpenThread,
  type NeedsYouKind,
  plainReply,
} from "../needsYouCard/needsYouCard.logic";
import { findLatestTaskList } from "../session-logic";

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

/** Names one result until the thread is visited, so marking it unread later brings it back to Home. */
const unreadKey = (result: string, thread: EnvironmentThreadShell) =>
  `${result}|${thread.lastVisitedAt ?? ""}`;

/** Threads that wait on the user: stopped agents first, then errors, then unread results. */
export function waitingThreads(
  threads: ReadonlyArray<EnvironmentThreadShell>,
  now: number,
): ReadonlyArray<WaitingThread> {
  const stopped = collectNeedsYouItems(threads, { since: 0, now }).map((item) =>
    needsAnswer(item.kind) ? item : { ...item, key: unreadKey(item.key, item.thread) },
  );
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
    const result = `${key}|finished|${thread.latestRun!.runId}`;
    return [{ key: unreadKey(result, thread), kind: "finished", threadRef, thread, at }];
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
  thread.latestRun?.startedAt ?? thread.latestRun?.requestedAt ?? null;

export interface CurrentTask {
  readonly text: string;
  /** Where the task is in the agent's own to-do list, when it comes from there. */
  readonly step: { readonly number: number; readonly count: number } | null;
}

/** The task at hand: the to-do step in progress, else what the user last asked. */
export function currentTask(thread: ThreadStructure | null): CurrentTask | null {
  if (thread === null) return null;
  const steps = findLatestTaskList(thread)?.steps ?? [];
  const running = steps.find((step) => step.status === "running");
  if (running !== undefined) {
    const done = steps.filter((step) => step.status === "completed").length;
    return { text: running.text, step: { number: done + 1, count: steps.length } };
  }
  const asked = thread.visibleTurnItems.findLast(
    ({ item }) => item.type === "user_message" && item.createdBy === "user" && item.text.trim(),
  )?.item;
  const text = asked?.type === "user_message" ? headline(plainReply(asked.text)) : "";
  return text === "" ? null : { text, step: null };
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
