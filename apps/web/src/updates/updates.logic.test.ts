import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { presentThreadShell } from "@t3tools/client-runtime/state/models";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2ThreadShell } from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import { nextWaitingThread, openThreads, waitingThreads } from "./updates.logic";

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

describe("nextWaitingThread", () => {
  const waiting = waitingThreads([thread("a", asks(2)), thread("b", asks(1))], NOW);
  const [a, b] = waiting.map((item) => scopedThreadKey(item.threadRef));

  it("goes through every waiting thread and round again", () => {
    expect(nextWaitingThread(waiting, null)?.thread.id).toBe("a");
    expect(nextWaitingThread(waiting, "other")?.thread.id).toBe("a");
    expect(nextWaitingThread(waiting, a!)?.thread.id).toBe("b");
    expect(nextWaitingThread(waiting, b!)?.thread.id).toBe("a");
  });

  it("has nowhere to go when only the open thread waits, or none do", () => {
    expect(nextWaitingThread(waiting.slice(0, 1), a!)).toBeNull();
    expect(nextWaitingThread([], null)).toBeNull();
  });
});

describe("openThreads", () => {
  it("lists every open thread once, and leaves out the ones put away", () => {
    const { waiting, working, quiet } = openThreads(
      [
        thread("old", { updatedAt: time(50) }),
        thread("read", ended("completed", 5, 1)),
        thread("busy", { status: "running", activeRunId: "r", latestRunId: "r" }),
        thread("asks", asks(1)),
        thread("settled", { settledOverride: "settled" }),
        thread("archived", { archivedAt: time(1) }),
        thread("snoozed", { snoozedUntil: time(-60), snoozedAt: time(1) }),
        thread("helper", {
          lineage: {
            rootThreadId: "busy",
            parentThreadId: "busy",
            relationshipToParent: "subagent",
          },
        }),
      ],
      NOW,
    );
    expect(waiting.map((item) => item.thread.id)).toEqual(["asks"]);
    expect(working.map((item) => item.id)).toEqual(["busy"]);
    expect(quiet.map((item) => item.id)).toEqual(["read", "old"]);
  });
});
