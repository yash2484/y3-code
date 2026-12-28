import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { presentThreadShell } from "@t3tools/client-runtime/state/models";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2ThreadShell } from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import {
  headline,
  homeStatus,
  homeThreads,
  isDisconnected,
  nextWaitingThread,
  readRemovals,
  shortNote,
  waitingThreads,
} from "./home.logic";

const NOW = Date.parse("2026-12-27T12:00:00.000Z");
const time = (minutesAgo: number) => DateTime.makeUnsafe(NOW - minutesAgo * 60_000);
const ENV = EnvironmentId.make("env");

function thread(id: string, changes: Record<string, unknown> = {}): EnvironmentThreadShell {
  const { run, ...shell } = changes;
  const raw = {
    id,
    projectId: "shop",
    title: `Thread ${id}`,
    providerInstanceId: "codex",
    modelSelection: { instanceId: "codex", model: "gpt-5.4" },
    runtimeMode: "approval-required",
    interactionMode: "default",
    branch: null,
    worktreePath: null,
    activeProviderThreadId: null,
    lineage: { rootThreadId: id, parentThreadId: null, relationshipToParent: null },
    forkedFrom: null,
    createdBy: "user",
    creationSource: "web",
    latestRunId: null,
    activeRunId: null,
    status: "idle",
    pendingRuntimeRequest: null,
    latestVisibleMessage: null,
    latestUserMessageAt: null,
    hasActionableProposedPlan: false,
    pendingBackgroundTasks: [],
    itemCount: 0,
    visibleItemCount: 0,
    createdAt: time(60),
    updatedAt: time(5),
    archivedAt: null,
    settledOverride: null,
    settledAt: null,
    deletedAt: null,
    ...shell,
  };
  const presented = presentThreadShell(ENV, raw as unknown as OrchestrationV2ThreadShell, null);
  return run === undefined
    ? presented
    : { ...presented, runtime: null, ...(run as Partial<EnvironmentThreadShell>) };
}
const iso = (minutesAgo: number) => new Date(NOW - minutesAgo * 60_000).toISOString();
const ended = (status: string, minutesAgo: number, visitedMinutesAgo: number) => ({
  run: {
    latestRun: { runId: "run", status, completedAt: iso(minutesAgo) },
    lastVisitedAt: iso(visitedMinutesAgo),
  },
});
const asks = (minutesAgo: number) => ({
  latestRunId: "run",
  activeRunId: "run",
  status: "waiting",
  pendingRuntimeRequest: { id: "request", kind: "command", createdAt: time(minutesAgo) },
});

describe("waitingThreads", () => {
  it("puts stopped agents before errors, and errors before unread results", () => {
    const waiting = waitingThreads(
      [
        thread("read", ended("completed", 5, 1)),
        thread("done", ended("completed", 30, 40)),
        thread("broke", ended("failed", 20, 40)),
        thread("asks", asks(1)),
        thread("settled", { ...ended("completed", 5, 40), settledOverride: "settled" }),
      ],
      NOW,
    );
    expect(waiting.map((item) => [item.thread.id, item.kind])).toEqual([
      ["asks", "approval"],
      ["broke", "failed"],
      ["done", "finished"],
    ]);
  });
});

describe("readRemovals", () => {
  const listed = (item: EnvironmentThreadShell) => waitingThreads([item], NOW);
  const over = (key: string, item: EnvironmentThreadShell) => readRemovals([key], [item]);

  it.each(["completed", "failed"])("ends a removal only once its result is read: %s", (status) => {
    const unread = thread("a", ended(status, 5, 40));
    const { key } = listed(unread)[0]!;
    expect(over(key, unread)).toEqual([]);
    expect(over(key, thread("a", ended(status, 5, 1)))).toEqual([key]);
    // Marking it unread always sets the same visit time, just before the run ended.
    expect(listed(thread("a", ended(status, 5, 6)))[0]!.key).toBe(key);
    // Another thread, or one still showing an older run, says nothing about this result.
    expect(over(key, thread("b", ended(status, 5, 1)))).toEqual([]);
    const older = ended(status, 50, 1);
    older.run.latestRun.runId = "older";
    expect(over(key, thread("a", older))).toEqual([]);
    // Neither does snoozing it, nor a cached copy from before the run ended.
    const snoozed = { ...ended(status, 5, 40), snoozedUntil: time(-60), snoozedAt: time(1) };
    expect(over(key, thread("a", snoozed))).toEqual([]);
    const cached = ended("running", 5, 1);
    expect(
      over(
        key,
        thread("a", { run: { latestRun: { ...cached.run.latestRun, completedAt: null } } }),
      ),
    ).toEqual([]);
  });
});

describe("nextWaitingThread", () => {
  const waiting = waitingThreads([thread("a", asks(2)), thread("b", asks(1))], NOW);
  const [a, b] = waiting.map((item) => scopedThreadKey(item.threadRef));

  it("goes through every waiting thread and round again", () => {
    expect(nextWaitingThread(waiting, null)?.thread.id).toBe("a");
    expect(nextWaitingThread(waiting, "other")?.thread.id).toBe("a");
    expect(nextWaitingThread(waiting, a!)?.thread.id).toBe("b");
    expect(nextWaitingThread(waiting, b!)?.thread.id).toBe("a");
  });

  it("goes on from a result that reading took off the list", () => {
    const results = waitingThreads(
      [
        thread("a", asks(2)),
        thread("c", ended("completed", 9, 40)),
        thread("d", ended("completed", 8, 40)),
      ],
      NOW,
    );
    const opened = results[1]!;
    const left = results.filter((item) => item !== opened);
    const openKey = scopedThreadKey(opened.threadRef);
    expect(nextWaitingThread(left, openKey, opened)?.thread.id).toBe("d");
    expect(nextWaitingThread(left, "other", opened)?.thread.id).toBe("a");
  });

  it("has nowhere to go when only the open thread waits, or none do", () => {
    expect(nextWaitingThread(waiting.slice(0, 1), a!)).toBeNull();
    expect(nextWaitingThread([], null)).toBeNull();
  });
});

describe("homeThreads", () => {
  const busy = (id: string, minutesAgo: number) =>
    thread(id, {
      run: {
        runtime: { status: "running" },
        latestRun: { runId: "r", status: "running", startedAt: iso(minutesAgo), completedAt: null },
      },
    });

  it("lists agents that need an answer, then the ones at work, and leaves idle threads out", () => {
    const threads = [
      thread("idle"),
      thread("read", ended("completed", 5, 1)),
      busy("early", 30),
      busy("late", 2),
      thread("asks", asks(1)),
      thread("done", ended("completed", 30, 40)),
      thread("broke", ended("failed", 20, 40)),
      { ...busy("settled", 1), settledOverride: "settled" } as EnvironmentThreadShell,
      {
        ...busy("helper", 1),
        lineage: {
          rootThreadId: "early",
          parentThreadId: "early",
          relationshipToParent: "subagent",
        },
      } as EnvironmentThreadShell,
    ];
    const { active, ended: results } = homeThreads(threads, waitingThreads(threads, NOW), NOW);
    expect(active.map((item) => [item.thread.id, item.waiting?.kind])).toEqual([
      ["asks", "approval"],
      ["late", undefined],
      ["early", undefined],
    ]);
    expect(results.map((item) => item.thread.id)).toEqual(["broke", "done"]);
  });
});

it("keeps an agent at work on Home while its environment reconnects", () => {
  const lost = {
    ...thread("a", { run: { runtime: { status: "running" } } }),
    connectionPhase: "reconnecting",
  } as unknown as EnvironmentThreadShell;
  expect(isDisconnected(lost)).toBe(true);
  expect(homeThreads([lost], [], NOW).active).toHaveLength(1);
});

describe("homeStatus", () => {
  it("names the one thread that needs the user, and counts the rest", () => {
    const working = { thread: thread("a"), waiting: null };
    const asking = (id: string) => {
      const [waiting] = waitingThreads([thread(id, asks(1))], NOW);
      return { thread: waiting!.thread, waiting: waiting! };
    };
    expect(homeStatus([])).toEqual({ tone: "quiet", count: 0, only: null });
    expect(homeStatus([working, working])).toEqual({ tone: "working", count: 2, only: null });
    expect(homeStatus([asking("b"), working])).toMatchObject({
      tone: "waiting",
      count: 1,
      only: { id: "b" },
    });
    expect(homeStatus([asking("b"), asking("c")])).toMatchObject({ count: 2, only: null });
  });
});

describe("shortNote", () => {
  it("keeps a short message whole, without its Markdown", () => {
    expect(shortNote("Both **pass**.\n\nNext: the `speed` limits.")).toBe(
      "Both pass. Next: the speed limits.",
    );
    expect(shortNote("- Reading the routes\n- Fixing `src/app.ts`")).toBe(
      "Reading the routes. Fixing src/app.ts",
    );
    expect(shortNote("")).toBe("");
  });

  it("keeps the end of a long message, which says what comes next", () => {
    const found = "The reviewer found that the camera slows down on older phones when it rains.";
    const next = "I'm making the rain lighter there, then I'll run the checks again.";
    const note = shortNote(`${found} ${found} ${found} ${next}`);
    expect(note).toBe(`${found} ${next}`);
  });
});

describe("headline", () => {
  it.each([
    ["Done.\nThe login page works again.", "The login page works again."],
    ["What I changed today:\n• The login page works again.", "The login page works again."],
    ["Done", "Done"],
    ["", ""],
  ])("finds the line that tells what happened in %j", (reply, expected) => {
    expect(headline(reply)).toBe(expected);
  });
});
