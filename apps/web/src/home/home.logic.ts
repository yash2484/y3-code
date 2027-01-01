import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  type EnvironmentThreadShell,
  resolveThreadWorkingStartedAt,
  type ThreadStructureVisibleTurnItem,
} from "@t3tools/client-runtime/state/models";
import type { ThreadCheckpointSummary } from "@t3tools/client-runtime/state/thread-checkpoints";
import { repositoryFilePath, turnChanges } from "@t3tools/client-runtime/state/thread-repositories";
import type { PendingThreadRequests } from "@t3tools/client-runtime/state/thread-requests";
import {
  hasUnseenCompletion,
  resolveThreadListStatus,
} from "@t3tools/client-runtime/state/thread-status";
import { hasUnseenRunFailure } from "@t3tools/client-runtime/state/thread-settled";
import type { RunId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts/orchestrationV2";
import { fileDisplayName, workspaceRelativeFilePath } from "@t3tools/shared/path";

import type { FaceMood } from "../faces/faces.logic";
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

/** How the run of an agent that is no longer at work ended. */
export type EndedAs = "finished" | "failed" | "limited" | "stopped";

/** An agent at work, or stopped until the user answers it. */
export interface ActiveThread {
  readonly thread: EnvironmentThreadShell;
  readonly waiting: WaitingThread | null;
  /** Set when its run ended while its row was open, which keeps the row in the list. */
  readonly ended?: EndedAs;
}

interface HomeThreads {
  readonly active: ReadonlyArray<ActiveThread>;
  readonly ended: ReadonlyArray<WaitingThread>;
}

/**
 * What Home lists: agents at work, the ones the user must answer first, and what ended unread,
 * newest first. `waiting` leaves out results the user removed.
 */
export function homeThreads(
  threads: ReadonlyArray<EnvironmentThreadShell>,
  waiting: ReadonlyArray<WaitingThread>,
  now: number,
): HomeThreads {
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

export const threadKeyOf = (thread: EnvironmentThreadShell) =>
  scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));

/** The row whose details show, and the rows on screen when it opened. */
export interface OpenRow {
  readonly key: string;
  readonly order: ReadonlyArray<string>;
}

/**
 * The rows to show. While one is open it stays listed even if its agent finishes, and no row
 * moves past another: the page would jump under the user, and moving a text box in it blurs it.
 */
export function homeRows(
  { active, ended }: HomeThreads,
  open: OpenRow | null,
  openThread: EnvironmentThreadShell | null,
): HomeThreads {
  if (open === null || openThread === null) return { active, ended };
  const isActive = active.some((item) => threadKeyOf(item.thread) === open.key);
  const rows = isActive
    ? active
    : [...active, { thread: openThread, waiting: null, ended: endedAs(openThread) }];
  const places = new Map(open.order.map((key, index) => [key, index]));
  const placeOf = (item: ActiveThread) => places.get(threadKeyOf(item.thread)) ?? places.size;
  return {
    active: rows.toSorted((left, right) => placeOf(left) - placeOf(right)),
    ended: ended.filter((item) => threadKeyOf(item.thread) !== open.key),
  };
}

const MOODS: Record<EndedAs, FaceMood> = {
  finished: "done",
  failed: "failed",
  limited: "failed",
  stopped: "idle",
};
/** What the face beside an agent shows. */
export const moodOf = ({ waiting, ended }: ActiveThread): FaceMood =>
  ended ? MOODS[ended] : waiting ? "asks" : "working";

function endedAs(thread: EnvironmentThreadShell): EndedAs {
  const status = resolveThreadListStatus(thread);
  if (status === "failed" || status === "limited") return status;
  switch (thread.latestRun?.status) {
    case "failed":
      return "failed";
    case "interrupted":
    case "cancelled":
      return "stopped";
    default:
      return "finished";
  }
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
// A shorter ending, such as "This changes nothing.", needs the sentence before it.
const MIN_NOTE_LENGTH = 60;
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
  while (
    all.length > 0 &&
    (note.length < MIN_NOTE_LENGTH || all.at(-1)!.length + 1 + note.length <= MAX_NOTE_LENGTH)
  ) {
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

const TOOLS = new Set<string>([
  "command_execution",
  "file_change",
  "file_search",
  "web_search",
  "dynamic_tool",
]);

/** The tool an agent's run is on right now. */
export const currentActivity = (
  rows: ReadonlyArray<ThreadStructureVisibleTurnItem>,
  runId: RunId | null,
): ThreadStructureVisibleTurnItem | null =>
  rows.findLast(
    ({ item }) => item.runId === runId && item.status === "running" && TOOLS.has(item.type),
  ) ?? null;

/** Something the agent said while it worked, and what it did before it spoke again. */
export interface TurnStep {
  readonly id: string;
  readonly runId: RunId | null;
  readonly note: string;
  readonly commands: number;
  readonly files: number;
}

export interface AgentTurn {
  /** The user's message that began it, or null when that is not loaded. */
  readonly ask: string | null;
  readonly steps: ReadonlyArray<TurnStep>;
  /** Some of the work is not loaded. */
  readonly isPartial: boolean;
}

/**
 * What the agent did since the user's last message. Answers to its questions, and runs started by
 * background work, a usage limit or the Resume button, still belong to that message.
 */
export function currentTurn(
  {
    visibleTurnItems: rows,
    runs,
  }: Pick<OrchestrationV2ThreadProjection, "visibleTurnItems" | "runs">,
  history: {
    readonly hasMoreHistory: boolean;
    readonly gaps?: ReadonlyArray<{ readonly ordinal: number }>;
  },
): AgentTurn {
  // Resume sends an empty message in the user's name.
  const resumes = new Set(
    runs
      .filter((run) => run.manualContinuationOfRunId !== undefined)
      .map((run) => run.userMessageId),
  );
  const startOf = (createdBy: "user" | "agent") =>
    rows.findLastIndex(
      ({ item }) =>
        item.type === "user_message" &&
        item.createdBy === createdBy &&
        item.status !== "pending" &&
        item.idleCompaction === undefined &&
        !item.messageId.startsWith("async-answer:") &&
        !resumes.has(item.messageId),
    );
  const asked = startOf("user");
  const first = rows[asked]?.item;
  // A thread that another agent started may have no message from the user.
  const start = asked === -1 ? startOf("agent") : asked;
  let isPartial =
    first === undefined
      ? history.hasMoreHistory
      : (history.gaps ?? []).some((gap) => gap.ordinal > first.ordinal);
  const steps: Array<Omit<TurnStep, "files"> & { commands: number; files: Set<string> }> = [];
  for (const { item } of rows.slice(start + 1)) {
    if (item.deferredWork !== undefined) isPartial = true;
    if (item.type === "assistant_message") {
      if (item.streaming || plainText(item.text) === "") continue;
      const { id, runId, text: note } = item;
      steps.push({ id, runId, note, commands: 0, files: new Set() });
      continue;
    }
    const step = steps.at(-1);
    if (step === undefined) continue;
    if (item.type === "command_execution" && item.status !== "running") step.commands += 1;
    if (item.type === "file_change" && item.status === "completed") {
      const paths = item.changes?.length
        ? item.changes.map((change) => change.path)
        : [item.fileName];
      for (const path of paths) step.files.add(path);
    }
  }
  return {
    ask:
      first?.type === "user_message"
        ? plainText(first.text) || first.attachments.map(({ name }) => name).join(", ")
        : null,
    steps: steps.map((step) => ({ ...step, files: step.files.size })),
    isPartial,
  };
}

/** The steps without the last note when the agent's row, on this run, already shows it. */
export function stepsBefore(
  { steps }: AgentTurn,
  runId: RunId | null,
  ended: EndedAs | undefined,
): ReadonlyArray<TurnStep> {
  const isShown = ended ? ended === "finished" : steps.at(-1)?.runId === runId;
  return isShown ? steps.slice(0, -1) : steps;
}

const MAX_FILES = 3;

export interface ChangedFile {
  readonly path: string;
  /** The file's name, with its folder when another file has the same one. */
  readonly name: string;
  readonly lines: { readonly additions: number; readonly deletions: number } | null;
}

/**
 * The files one run changed. Agents report the files they edit but rarely how many lines, which
 * are known once the run ends and `checkpoint` compares the folder with how it was before.
 */
export function changedFiles(
  rows: ReadonlyArray<ThreadStructureVisibleTurnItem>,
  checkpoint: ThreadCheckpointSummary | null,
  runId: RunId | null,
  root: string | null,
): { readonly shown: ReadonlyArray<ChangedFile>; readonly more: number } {
  const files = new Map<string, ChangedFile["lines"]>();
  let count = 0;
  if (checkpoint !== null) {
    const { rootFiles, repositories, totals } = turnChanges(checkpoint);
    for (const file of rootFiles) files.set(file.path, file);
    for (const { relativePath, files: changed, name } of repositories) {
      for (const file of changed) {
        files.set(repositoryFilePath(relativePath ?? name, file.path), file);
      }
    }
    count = totals.count;
  } else {
    for (const { item } of rows) {
      if (item.type !== "file_change" || item.runId !== runId || item.status !== "completed") {
        continue;
      }
      const paths = item.changes?.length
        ? item.changes.map((change) => change.path)
        : [item.fileName];
      for (const raw of paths) {
        const path = workspaceRelativeFilePath(raw, root) ?? raw;
        const before = files.has(path) ? files.get(path)! : { additions: 0, deletions: 0 };
        const isCounted =
          before !== null &&
          paths.length === 1 &&
          item.additions !== undefined &&
          item.deletions !== undefined;
        files.set(
          path,
          isCounted
            ? {
                additions: before.additions + item.additions!,
                deletions: before.deletions + item.deletions!,
              }
            : null,
        );
      }
    }
    count = files.size;
  }
  const names = [...files.keys()].map(fileDisplayName);
  const shown = [...files].slice(0, MAX_FILES).map(([path, lines], index): ChangedFile => {
    const name = names[index]!;
    return {
      path,
      name:
        names.indexOf(name) === names.lastIndexOf(name)
          ? name
          : path.split(/[\\/]/).slice(-2).join("/"),
      lines: lines && { additions: lines.additions, deletions: lines.deletions },
    };
  });
  return { shown, more: count - shown.length };
}

/**
 * What sending a reply does, which is what the thread's own message box would do: answer an open
 * question, decline an approval and say what to do instead, or send a message.
 */
export interface ReplyTarget {
  readonly kind: "message" | "answer" | "feedback" | "redirect" | "chat";
  /** The request the text replies to. */
  readonly requestId: string | null;
}

/** `typedRequestId` is the question a typed answer fits; any other is only for the chat. */
export function replyTarget(
  requests: PendingThreadRequests,
  typedRequestId: string | null,
): ReplyTarget {
  const [question] = oldestFirst(requests.userInputs);
  if (question) {
    const { requestId } = question;
    return { kind: requestId === typedRequestId ? "answer" : "chat", requestId };
  }
  const [approval] = oldestFirst(requests.approvals);
  if (approval) {
    const { requestId, supportsFeedback, responseCapability } = approval;
    const takesFeedback = supportsFeedback && responseCapability === "live";
    return { kind: takesFeedback ? "feedback" : "redirect", requestId };
  }
  return { kind: "message", requestId: null };
}

export const oldestFirst = <T extends { readonly createdAt: string }>(items: ReadonlyArray<T>) =>
  items.toSorted((left, right) => left.createdAt.localeCompare(right.createdAt));
