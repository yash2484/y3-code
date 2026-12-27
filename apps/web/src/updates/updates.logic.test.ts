import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import { presentThreadShell } from "@t3tools/client-runtime/state/models";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2ThreadShell } from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import {
  belongsTo,
  folderKey,
  folderThreads,
  nextWaitingThread,
  parseDefaultFolders,
  resolveFolders,
  waitingThreads,
} from "./updates.logic";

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
const project = (id: string, workspaceRoot: string, more: Record<string, unknown> = {}) =>
  ({ id, environmentId: ENV, title: id, workspaceRoot, ...more }) as unknown as EnvironmentProject;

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

describe("resolveFolders", () => {
  const shop = project("shop", "C:\\dev\\shop");
  const blog = project("blog", "C:\\dev\\blog");
  const dev = project("dev", "C:\\dev", {
    trackedFolders: [{ path: "C:\\dev\\api", name: "api", discovered: true }],
  });
  const resolve = (
    changes: Partial<Parameters<typeof resolveFolders>[0]> = {},
    followed: Partial<Parameters<typeof resolveFolders>[0]["followed"]> = {},
  ) =>
    resolveFolders({
      defaults: parseDefaultFolders("C:\\dev\\shop=The shop; C:\\dev\\api"),
      projects: [shop, blog, dev],
      threads: [],
      scratchRoot: null,
      ...changes,
      followed: { since: NOW - 60_000, added: {}, hidden: {}, ...followed },
    });
  const titles = (folders: ReadonlyArray<{ readonly title: string }>) =>
    folders.map((folder) => folder.title);

  it("shows the chosen folders and offers the rest, but not a folder of repositories", () => {
    const { shown, others } = resolve();
    expect(titles(shown)).toEqual(["The shop", "api"]);
    expect(titles(others)).toEqual(["blog"]);
    expect(shown[0]).toMatchObject({ project: { id: "shop" }, ownProject: true });
    // Not a project of its own, so its threads start in the one around it.
    expect(shown[1]).toMatchObject({ project: { id: "dev" }, ownProject: false });
  });

  it("follows a project the user writes in after the page was first opened", () => {
    const at = (minutesAgo: number) =>
      thread("t", { projectId: "blog", latestUserMessageAt: time(minutesAgo) });
    expect(titles(resolve({ threads: [at(5)] }).shown)).not.toContain("blog");
    expect(titles(resolve({ threads: [at(0)] }).shown)).toContain("blog");
  });

  it("keeps a hidden project away until the user writes in it again", () => {
    const hidden = { [folderKey("C:\\dev\\shop")]: NOW - 30_000 };
    const wrote = (at: number) => thread("t", { latestUserMessageAt: DateTime.makeUnsafe(at) });
    expect(titles(resolve({ threads: [wrote(NOW - 40_000)] }, { hidden }).shown)).toEqual(["api"]);
    expect(titles(resolve({ threads: [wrote(NOW)] }, { hidden }).shown)).toEqual([
      "The shop",
      "api",
    ]);
  });

  it("matches threads by project or checkout, never by a similar folder name", () => {
    const [shopFolder, api] = resolve().shown;
    const inDev = (worktreePath: string | null) => thread("t", { projectId: "dev", worktreePath });
    expect(belongsTo(thread("t"), shopFolder!)).toBe(true);
    expect(belongsTo(inDev(null), api!)).toBe(false);
    expect(belongsTo(inDev("C:\\dev\\api\\.worktrees\\x"), api!)).toBe(true);
    expect(belongsTo(inDev("C:\\dev\\api-old"), api!)).toBe(false);
  });

  it("tells working threads from the last one", () => {
    const { latest, running } = folderThreads(
      [
        thread("old", { updatedAt: time(50) }),
        thread("busy", { status: "running", activeRunId: "r", latestRunId: "r" }),
      ],
      resolve().shown[0]!,
    );
    expect(latest?.id).toBe("busy");
    expect(running.map((item) => item.id)).toEqual(["busy"]);
  });
});
