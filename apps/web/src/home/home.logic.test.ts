import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { presentThreadShell } from "@t3tools/client-runtime/state/models";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { EnvironmentId, RunId } from "@t3tools/contracts/baseSchemas";
import type { ThreadCheckpointSummary } from "@t3tools/client-runtime/state/thread-checkpoints";
import type { PendingThreadRequests } from "@t3tools/client-runtime/state/thread-requests";
import type { ThreadStructureVisibleTurnItem } from "@t3tools/client-runtime/state/models";
import type { OrchestrationV2ThreadShell } from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import {
  changedFiles,
  currentActivity,
  currentTurn,
  type EndedAs,
  headline,
  homeRows,
  homeStatus,
  homeThreads,
  isDisconnected,
  nextWaitingThread,
  readRemovals,
  replyTarget,
  shortNote,
  stepsBefore,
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

  it("does not end up with only a short last sentence", () => {
    const plan = `I'll measure the versions ${"one after another and ".repeat(8)}compare them.`;
    expect(shortNote(`Understood. ${plan} This changes nothing.`)).toBe(
      `${plan} This changes nothing.`,
    );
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

describe("homeRows", () => {
  const active = (id: string) => ({ thread: thread(id), waiting: null });
  const key = (id: string) => `${ENV}:${id}`;
  const ids = (rows: ReturnType<typeof homeRows>) => rows.active.map((item) => item.thread.id);

  it("keeps the rows around an open one in place, and puts new ones after them", () => {
    const open = { key: key("b"), order: [key("a"), key("b"), key("c")] };
    // React moves a row when one that was after it comes before it, which takes its focus away.
    const now = { active: ["new", "c", "b", "a"].map(active), ended: [] };
    expect(ids(homeRows(now, open, thread("b")))).toEqual(["a", "b", "c", "new"]);
    expect(ids(homeRows(now, null, null))).toEqual(["new", "c", "b", "a"]);
    // A thread deleted meanwhile leaves nothing open.
    expect(ids(homeRows(now, open, null))).toEqual(["new", "c", "b", "a"]);
  });

  it.each([
    ["completed", 40, "finished"],
    ["failed", 40, "failed"],
    // Read on another device, so it is in neither list.
    ["completed", 1, "finished"],
    ["interrupted", 40, "stopped"],
  ])("keeps an open agent that %s in its place, in one list", (status, visited, endedAs) => {
    const over = thread("b", ended(status, 5, visited));
    const lists = homeThreads([over], waitingThreads([over], NOW), NOW);
    const open = { key: key("b"), order: [key("a"), key("b"), key("c")] };
    const rows = homeRows({ ...lists, active: [active("c"), active("a")] }, open, over);
    expect(ids(rows)).toEqual(["a", "b", "c"]);
    expect(rows.active[1]?.ended).toBe(endedAs);
    expect(rows.ended).toEqual([]);
  });
});

const RUN = RunId.make("run");
const item = (type: string, status: string, fields: Record<string, unknown> = {}) =>
  ({
    item: { id: `${type}-${status}`, runId: RUN, type, status, ...fields },
  }) as unknown as ThreadStructureVisibleTurnItem;

describe("currentActivity", () => {
  it("is the last tool still running in this run", () => {
    const tests = item("command_execution", "running");
    const rows = [
      item("file_change", "completed"),
      tests,
      item("reasoning", "running"),
      item("subagent", "running"),
      item("command_execution", "waiting"),
      item("command_execution", "running", { runId: "later" }),
    ];
    expect(currentActivity(rows, RUN)).toBe(tests);
    expect(currentActivity([item("command_execution", "completed")], RUN)).toBeNull();
  });
});

describe("changedFiles", () => {
  const edit = (fileName: string, fields: Record<string, unknown> = {}) =>
    item("file_change", "completed", { fileName, ...fields });

  it("names each file once, and gives line counts only when every edit has them", () => {
    const files = changedFiles(
      [
        edit("/shop/src/Menu.tsx", { additions: 4, deletions: 1 }),
        edit("/shop/src/menu.css", { additions: 2, deletions: 0 }),
        edit("src/Menu.tsx", { additions: 3, deletions: 0 }),
        edit("/shop/src/menu.css"),
        edit("a", { changes: [{ path: "/shop/web/index.ts" }, { path: "/shop/api/index.ts" }] }),
        item("file_change", "failed", { fileName: "/shop/broken.ts" }),
        item("file_change", "completed", { fileName: "/shop/before.ts", runId: "before" }),
      ],
      null,
      RUN,
      "/shop",
    );
    expect(files.shown).toEqual([
      { path: "src/Menu.tsx", name: "Menu.tsx", lines: { additions: 7, deletions: 1 } },
      { path: "src/menu.css", name: "menu.css", lines: null },
      { path: "web/index.ts", name: "web/index.ts", lines: null },
    ]);
    expect(files.more).toBe(1);
  });

  it("takes the counts of a run that ended from its checkpoint", () => {
    const summary = {
      files: [{ path: "src/Menu.tsx", kind: "modified", additions: 88, deletions: 2 }],
      filesTotal: { count: 5, additions: 90, deletions: 3 },
    } as unknown as ThreadCheckpointSummary;
    expect(changedFiles([edit("/shop/src/Menu.tsx")], summary, RUN, "/shop")).toEqual({
      shown: [{ path: "src/Menu.tsx", name: "Menu.tsx", lines: { additions: 88, deletions: 2 } }],
      more: 4,
    });
  });
});

describe("currentTurn", () => {
  const all = { hasMoreHistory: false };
  const said = (text: string, runId: string = RUN) =>
    item("assistant_message", "completed", { id: text, runId, text });
  const asked = (text: string, fields: object = {}) =>
    item("user_message", "completed", {
      createdBy: "user",
      messageId: text,
      attachments: [],
      text,
      ...fields,
    });
  const ran = (status = "completed") => item("command_execution", status);
  const edited = (...paths: ReadonlyArray<string>) =>
    item("file_change", "completed", {
      fileName: paths[0],
      changes: paths.map((path) => ({ path })),
    });
  const turnOf = (
    rows: ReadonlyArray<ThreadStructureVisibleTurnItem>,
    history: Parameters<typeof currentTurn>[1] = all,
    runs: ReadonlyArray<object> = [],
  ) => {
    const visibleTurnItems = rows.map((each, ordinal) => ({
      ...each,
      item: { ...each.item, ordinal },
    }));
    return currentTurn(
      { visibleTurnItems, runs } as unknown as Parameters<typeof currentTurn>[0],
      history,
    );
  };
  const told = (turn: ReturnType<typeof turnOf>) =>
    turn.steps.map((step) => [step.note, step.commands, step.files]);

  it("counts what the agent did after each note since the last message", () => {
    const turn = turnOf([
      asked("Old question"),
      said("Old answer"),
      asked("Fix the menu"),
      ran(),
      said("Looking."),
      ran(),
      ran("failed"),
      said("Editing."),
      edited("a.ts", "b.ts"),
      edited("a.ts"),
      ran("running"),
    ]);
    expect(turn.ask).toBe("Fix the menu");
    expect(told(turn)).toEqual([
      ["Looking.", 2, 0],
      ["Editing.", 0, 2],
    ]);
    expect(turn.isPartial).toBe(false);
  });

  it("keeps the message while the agent goes on in new runs", () => {
    const turn = turnOf(
      [
        asked("Write the brief"),
        said("Running the checks.", "one"),
        asked("The checks finished", { createdBy: "agent", runId: "two" }),
        said("Reading them.", "two"),
        asked("Continue where you left off.", { createdBy: "agent", runId: "three" }),
        said("Writing.", "three"),
        asked("", { runId: "four", messageId: "resume" }),
        said("Nearly done.", "four"),
        asked("Waits its turn", { status: "pending" }),
        asked("/compact", { idleCompaction: {} }),
      ],
      all,
      [{ id: "four", userMessageId: "resume", manualContinuationOfRunId: "three" }],
    );
    expect(turn.ask).toBe("Write the brief");
    expect(turn.steps.map((step) => step.note)).toEqual([
      "Running the checks.",
      "Reading them.",
      "Writing.",
      "Nearly done.",
    ]);
  });

  it("starts again when the user steers a run that was resumed", () => {
    const turn = turnOf(
      [
        asked("Write the brief"),
        asked("", { runId: "two", messageId: "resume" }),
        said("Writing.", "two"),
        asked("Stop, fix the menu", { runId: "two", messageId: "steer" }),
        said("Looking at it.", "two"),
      ],
      all,
      [{ id: "two", userMessageId: "resume", manualContinuationOfRunId: "one" }],
    );
    expect(turn.ask).toBe("Stop, fix the menu");
    expect(turn.steps.map((step) => step.note)).toEqual(["Looking at it."]);
  });

  it("keeps the message when the user answers a question about it", () => {
    const turn = turnOf([
      asked("Build the importer"),
      said("Reading the schema."),
      asked("Which database?\nPostgres", { messageId: "async-answer:request" }),
      said("Using Postgres."),
    ]);
    expect(turn.ask).toBe("Build the importer");
    expect(turn.steps.map((step) => step.note)).toEqual(["Reading the schema.", "Using Postgres."]);
  });

  it("names the files of a message without words", () => {
    const attachments = [{ name: "menu.png" }, { name: "bug.png" }];
    expect(turnOf([asked("", { attachments })]).ask).toBe("menu.png, bug.png");
  });

  it("starts at the latest message when another agent started the thread", () => {
    const fromAgent = { createdBy: "agent" };
    const turn = turnOf([
      asked("First task", fromAgent),
      said("Did the first."),
      asked("Second task", fromAgent),
      said("On the second."),
    ]);
    expect(turn.ask).toBeNull();
    expect(turn.steps.map((step) => step.note)).toEqual(["On the second."]);
  });

  it("counts what follows a note without words for the note before it", () => {
    const code = "```ts\nlet a;\n```";
    expect(told(turnOf([asked("Go"), said("Trying this."), said(code), ran()]))).toEqual([
      ["Trying this.", 1, 0],
    ]);
  });

  it("leaves out a note still being written", () => {
    const writing = item("assistant_message", "running", { text: "I", streaming: true });
    expect(turnOf([asked("Go"), writing]).steps).toEqual([]);
  });

  it("says when part of the work is not loaded", () => {
    const rows = [asked("Old"), asked("Go"), said("On it.")];
    expect(turnOf(rows, { hasMoreHistory: true }).isPartial).toBe(false);
    expect(turnOf(rows, { hasMoreHistory: true, gaps: [{ ordinal: 0 }] }).isPartial).toBe(false);
    expect(turnOf(rows, { hasMoreHistory: true, gaps: [{ ordinal: 2 }] }).isPartial).toBe(true);
    expect(turnOf([said("On it.")], { hasMoreHistory: true })).toMatchObject({
      ask: null,
      isPartial: true,
    });
    const folded = item("command_execution", "completed", { deferredWork: {} });
    expect(turnOf([...rows, folded]).isPartial).toBe(true);
  });

  it("does not repeat the note its row shows", () => {
    const turn = turnOf([asked("Go"), said("First.", "one"), said("Second.", "two")]);
    const notes = (runId: string, ended?: EndedAs) =>
      stepsBefore(turn, RunId.make(runId), ended).map((step) => step.note);
    expect(notes("two")).toEqual(["First."]);
    // The agent has not said anything in its new run yet, so its row shows no note.
    expect(notes("three")).toEqual(["First.", "Second."]);
    // A finished row shows the last answer of any run, and a failed one the error.
    expect(notes("three", "finished")).toEqual(["First."]);
    expect(notes("two", "failed")).toEqual(["First.", "Second."]);
  });
});

describe("replyTarget", () => {
  const requests = (approvals: ReadonlyArray<object>, userInputs: ReadonlyArray<object> = []) =>
    ({
      approvals: approvals.map((approval) => ({ createdAt: iso(1), ...approval })),
      userInputs: userInputs.map((input) => ({ createdAt: iso(1), ...input })),
    }) as unknown as PendingThreadRequests;

  it("does with a reply what the thread's own message box does", () => {
    expect(replyTarget(requests([]), null)).toEqual({ kind: "message", requestId: null });
    expect(replyTarget(requests([{ requestId: "a" }]), null)).toEqual({
      kind: "redirect",
      requestId: "a",
    });
    expect(
      replyTarget(
        requests([
          { requestId: "b", createdAt: iso(1) },
          {
            requestId: "a",
            createdAt: iso(2),
            supportsFeedback: true,
            responseCapability: "live",
          },
        ]),
        null,
      ),
    ).toEqual({ kind: "feedback", requestId: "a" });
    const asked = requests([{ requestId: "a" }], [{ requestId: "q" }]);
    expect(replyTarget(asked, "q")).toEqual({ kind: "answer", requestId: "q" });
    expect(replyTarget(asked, null)).toEqual({ kind: "chat", requestId: "q" });
  });
});
