import {
  scopedThreadKey,
  scopeProjectRef,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import { AuthOrchestrationOperateScope, AuthOrchestrationReadScope } from "@t3tools/contracts/auth";
import {
  NodeId,
  PlanId,
  RuntimeRequestId,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts/baseSchemas";
import {
  ORCHESTRATION_V2_WS_METHODS,
  type OrchestrationV2Checkpoint,
  type OrchestrationV2RuntimeRequest,
  type OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import {
  USAGE_CONTRACT_VERSION,
  type UsageSummary,
  type UsageSummaryInput,
} from "@t3tools/contracts/usage";
import { compileResolvedKeybindingsConfig } from "@t3tools/shared/keybindings";
import type * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { page, userEvent } from "vite-plus/test/browser";
import { expect, it, vi } from "vite-plus/test";

import "~/index.css";
import "~/components/ChatView";
import "~/components/settings/AppearanceSettingsPanel";
import {
  armFreshSession,
  disarmFreshSession,
  readFreshSessionArm,
} from "~/components/chat/freshSessionArms";
import { DraftId, useComposerDraftStore } from "~/composerDraftStore";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { environmentSession, readEnvironmentScope } from "~/state/session";
import {
  answerRpc,
  CLAUDE_PROVIDER,
  dispatchedCommands,
  ENVIRONMENT_ID,
  type FakeDriver,
  type FakeThread,
  installFakeEnvironment,
  isThreadLoaded,
  PROJECT_ID,
  rejectPendingCommand,
  setFakeScopes,
  threadWithHistory,
  updateFakeThreads,
} from "../../test/fakeEnvironment";
import { openApp } from "../../test/openApp";
import { startHome } from "./homeState";

// The socket is the only fake layer, as in the other tests that open the whole app.
// oxlint-disable-next-line t3code/no-mock-soup-in-tests -- openApp has no other way to take a fake connection.
vi.mock("../../../../packages/client-runtime/src/connection/driver.ts", async (importOriginal) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

const NOW = Date.parse("2026-03-17T20:00:00.000Z");

function approval(name: string, minutesAgo: number): FakeThread {
  const thread = threadWithHistory(name, 1);
  const createdAt = DateTime.makeUnsafe(NOW - minutesAgo * 60_000);
  const id = RuntimeRequestId.make(`request-${name}`);
  const run = thread.runs[0]!;
  return {
    ...thread,
    runs: [{ ...run, status: "waiting", completedAt: null }],
    shell: {
      status: "waiting",
      activeRunId: run.id,
      pendingRuntimeRequest: { id, kind: "command", createdAt },
    },
    items: [
      ...thread.items,
      {
        ...thread.items[0]!,
        id: TurnItemId.make(`item-${name}`),
        ordinal: 9,
        status: "waiting",
        completedAt: null,
        requestId: id,
        type: "approval_request",
        requestKind: "command",
        prompt: `git push origin ${name}`,
      } as unknown as OrchestrationV2TurnItem,
    ],
    runtimeRequests: [
      {
        id,
        kind: "command",
        nodeId: NodeId.make(`node-${name}`),
        status: "pending",
        createdAt,
        resolvedAt: null,
        responseCapability: { type: "live" },
      } as unknown as OrchestrationV2RuntimeRequest,
    ],
  };
}

/** An agent stopped at a question, with these answers to choose from. */
function question(
  name: string,
  options: ReadonlyArray<string>,
  fields: Record<string, unknown> = {},
): FakeThread {
  const asking = approval(name, 3);
  return {
    ...asking,
    shell: {
      ...asking.shell,
      pendingRuntimeRequest: { ...asking.shell!.pendingRuntimeRequest!, kind: "user_input" },
    },
    items: [
      ...asking.items.slice(0, -1),
      {
        ...asking.items.at(-1)!,
        type: "user_input_request",
        questions: [
          {
            id: "color",
            header: "Color",
            question: "Which color should the button be?",
            options: options.map((label) => ({ label, description: `Use ${label}` })),
            ...fields,
          },
        ],
      } as unknown as OrchestrationV2TurnItem,
    ],
    runtimeRequests: [{ ...asking.runtimeRequests![0]!, kind: "user_input" }],
  };
}

/** An agent on its second run, whose first run ended with an answer. */
function busy(name: string, note?: string): FakeThread {
  const thread = threadWithHistory(name, 2);
  const run = thread.runs[1]!;
  const subagent = (id: string, status: string) => ({
    id: NodeId.make(id),
    status,
    title: `Subagent: ${id}`,
    prompt: "",
    progress: `${id} progress`,
    result: null,
    startedAt: null,
    completedAt: null,
    updatedAt: DateTime.makeUnsafe(NOW),
  });
  return {
    ...thread,
    runs: [thread.runs[0]!, { ...run, status: "running", completedAt: null }],
    items: thread.items.flatMap((item) =>
      item.type !== "assistant_message" || item.runId !== run.id
        ? [item]
        : note === undefined
          ? []
          : [{ ...item, text: note }],
    ),
    shell: { status: "running", activeRunId: run.id },
    subagents: (note === undefined
      ? []
      : [
          subagent("Reviewer", "running"),
          subagent("Tester", "completed"),
        ]) as unknown as NonNullable<FakeThread["subagents"]>,
  };
}

/** A thread that ended after the user last looked at it. */
function unread(name: string): FakeThread {
  return {
    ...threadWithHistory(name, 1),
    shell: { lastVisitedAt: DateTime.makeUnsafe("2020-01-01T00:00:00.000Z") },
  };
}

/** The same agent after its run ended with this answer, which the user has not read. */
function finished(thread: FakeThread, answer: string): FakeThread {
  const run = thread.runs.at(-1)!;
  const text = thread.items.find((item) => item.type === "assistant_message")!;
  return {
    ...thread,
    runs: [
      ...thread.runs.slice(0, -1),
      { ...run, status: "completed", completedAt: DateTime.makeUnsafe(NOW) },
    ],
    items: [
      ...thread.items,
      { ...text, id: TurnItemId.make(`${thread.id}-end`), runId: run.id, text: answer },
    ],
    subagents: [],
    shell: {
      ...thread.shell,
      status: "completed",
      activeRunId: null,
      pendingRuntimeRequest: null,
      lastVisitedAt: DateTime.makeUnsafe("2020-01-01T00:00:00.000Z"),
    },
  };
}

/** A tool an agent used or uses in its current run. */
const tool = (
  thread: FakeThread,
  id: string,
  type: string,
  fields: Record<string, unknown>,
): OrchestrationV2TurnItem =>
  ({
    ...thread.items[0]!,
    id: TurnItemId.make(`${thread.id}-${id}`),
    runId: thread.runs.at(-1)!.id,
    ordinal: 20,
    status: "completed",
    type,
    ...fields,
  }) as unknown as OrchestrationV2TurnItem;

/** Takes away the right to change threads. The app keeps its session between tests. */
async function readOnlyAccess(): Promise<AsyncDisposable> {
  const load = (canOperate: boolean) => {
    appAtomRegistry.refresh(environmentSession.sessionStateAtom(ENVIRONMENT_ID));
    return vi.waitFor(() =>
      expect(readEnvironmentScope(ENVIRONMENT_ID, AuthOrchestrationOperateScope)).toBe(canOperate),
    );
  };
  setFakeScopes([AuthOrchestrationReadScope]);
  await load(false);
  return {
    [Symbol.asyncDispose]: async () => {
      setFakeScopes();
      await load(true);
    },
  };
}

const main = page.getByRole("main");
const rowOf = (name: string) =>
  main.getByRole("button", { name: new RegExp(`^Thread ${name}\\b`) });
const replyTo = (name: string) => main.getByRole("textbox", { name: `Reply to Thread ${name}` });
const commandsOf = (type: string) =>
  dispatchedCommands().filter((command) => command.type === type);
const backdrops = () => [...main.element().querySelectorAll<HTMLCanvasElement>("canvas.absolute")];

// First, since the others leave their usage request unanswered, and the app goes on waiting for it.
it("shows what is left of the limits and the tokens used each day", async () => {
  const resetsAt = "2099-01-01T00:00:00.000Z";
  const limit = (id: string, label: string, usedPercent: number) => ({
    id,
    kind: id,
    label,
    usedPercent,
    windowDurationMins: 300,
    resetsAt,
  });
  using _environment = installFakeEnvironment([], {
    providers: [
      {
        ...CLAUDE_PROVIDER,
        usageLimits: {
          checkedAt: "2026-03-17T20:00:00.000Z",
          windows: [limit("session", "Session", 38), limit("weekly", "Weekly", 97)],
        },
      },
    ],
  });
  using _usage = answerRpc(WS_METHODS.serverGetUsageSummary, (input: UsageSummaryInput) =>
    Effect.succeed({
      contractVersion: USAGE_CONTRACT_VERSION,
      readAt: "2026-03-17T20:00:00.000Z",
      timeZone: input.timeZone,
      sinceDay: input.sinceDay,
      untilDay: input.untilDay,
      buckets: [
        {
          day: input.untilDay,
          provider: "claude",
          model: "claude-opus-5-6",
          totals: {
            uncachedInputTokens: 1_000_000,
            cachedInputTokens: 0,
            cacheCreationTokens: 0,
            outputTokens: 230_000,
            reasoningTokens: 0,
          },
          costUsd: 0,
          cacheSavingsUsd: 0,
          costSource: "modelPriced",
          records: 1,
          unpricedRecords: 0,
          sessions: 1,
        },
      ],
      sources: [
        {
          fingerprint: {
            hostId: "host",
            provider: "claude",
            resolvedHomePath: "/home",
            volumeId: "1",
          },
          status: "ok",
          scannedFiles: 1,
          skippedFiles: 0,
          malformedRecords: 0,
          distinctSessions: 1,
          message: null,
        },
      ],
      pricing: { status: "fresh", source: "test", fetchedAt: null, knownModels: 1 },
      scanDurationMs: 1,
    } satisfies UsageSummary),
  );
  await page.viewport(1280, 860);
  await using app = await openApp("/");

  await expect.element(main.getByText("62% left")).toBeVisible();
  await expect.element(main.getByText("3% left")).toHaveClass("text-error-foreground");
  await expect.element(main.getByText("Tokens, 14 days")).toBeVisible();
  await expect.element(main.getByText("Today 1.23M")).toBeVisible();
  await main.getByRole("link", { name: "Usage" }).click();
  await vi.waitFor(() => expect(app.router.state.location.pathname).toBe("/usage"));
});

it("shows what agents work on and need, and not idle threads", async () => {
  using _environment = installFakeEnvironment([
    threadWithHistory("idle", 1),
    busy("camera", "The lens works. Next: **the zoom**."),
    busy("shop"),
    approval("login", 3),
  ]);
  await using _app = await openApp("/");

  await expect.element(main.getByRole("heading", { name: "render needs you" })).toBeVisible();
  await expect.element(main.getByText("The lens works. Next: the zoom.")).toBeVisible();
  // Neither the user's message nor the answer from the run before stands in for a note.
  await expect.element(main.getByText("Getting started")).toBeVisible();
  await expect.element(main.getByText(/question/)).not.toBeInTheDocument();
  await expect.element(main.getByText("Needs approval: git push origin login")).toBeVisible();
  await expect.element(main.getByText("Thread idle")).not.toBeInTheDocument();
  expect(backdrops()[0]).toHaveClass("text-warning");

  await expect.element(main.getByText("1 subagent working")).toBeVisible();
  await expect.element(main.getByText("Reviewer progress")).not.toBeInTheDocument();
});

it("opens one agent at a time in place, and leads on to its chat", async () => {
  using _environment = installFakeEnvironment([
    busy("lens", "The lens works. Next: the zoom."),
    approval("door", 3),
  ]);
  await using app = await openApp("/");
  const home = app.router.state.location.pathname;
  const lens = rowOf("lens");

  await expect.element(lens).toHaveAttribute("aria-expanded", "false");
  await lens.click();
  await expect.element(lens).toHaveAttribute("aria-expanded", "true");
  const details = document.getElementById(lens.element().getAttribute("aria-controls")!)!;
  await expect.element(details).toBeVisible();
  await expect.element(main.getByText("Reviewer progress")).toBeVisible();
  await expect.element(main.getByText("Tester")).not.toBeInTheDocument();
  // An agent without a plan or changed files says nothing about them.
  await expect.element(main.getByRole("heading", { name: "Plan" })).not.toBeInTheDocument();
  await expect.element(main.getByRole("heading", { name: /Changed/ })).not.toBeInTheDocument();

  await rowOf("door").click();
  await expect.element(lens).toHaveAttribute("aria-expanded", "false");
  await expect.element(details).not.toBeVisible();
  await expect.element(replyTo("door")).toBeVisible();
  await rowOf("door").click();
  await expect.element(replyTo("door")).not.toBeInTheDocument();
  expect(app.router.state.location.pathname).toBe(home);

  await lens.click();
  await main.getByRole("button", { name: "Open chat" }).click();
  await vi.waitFor(() => expect(app.router.state.location.pathname).toContain("lens"));
});

it("shows what an open agent runs, its plan and the files it changed", async () => {
  const agent = busy("menu", "The new menu works on phones.");
  const edit = (path: string) => tool(agent, path, "file_change", { fileName: path });
  const working: FakeThread = {
    ...agent,
    items: [
      ...agent.items,
      ...["Menu.tsx", "menu.css", "Header.tsx", "Footer.tsx", "Nav.tsx"].map(edit),
      tool(agent, "tests", "command_execution", {
        status: "running",
        completedAt: null,
        input: "vp test menu",
        description: "Test the menu",
      }),
    ],
    plans: [
      {
        id: PlanId.make("plan-menu"),
        threadId: agent.id,
        runId: agent.runs.at(-1)!.id,
        nodeId: NodeId.make("node-menu"),
        status: "active",
        kind: "todo_list",
        steps: [
          { id: "1", text: "Build the new menu", status: "completed" },
          { id: "2", text: "Check it with the keyboard", status: "running" },
        ],
      },
    ],
  };
  using _environment = installFakeEnvironment([working]);
  await using _app = await openApp("/");

  await rowOf("menu").click();
  await expect.element(main.getByText("Running · Test the menu")).toBeVisible();
  await expect.element(main.getByText(/Check it with the keyboard/)).toBeVisible();
  await expect.element(main.getByText("menu.css")).toBeVisible();
  await expect.element(main.getByText("2 more files")).toBeVisible();
  await expect.element(main.getByText("Footer.tsx")).not.toBeInTheDocument();
  await expect.element(main.getByRole("group", { name: /additions/ })).not.toBeInTheDocument();

  // How many lines changed is known once the run ends and its checkpoint is taken.
  const checkpoint = {
    id: "checkpoint-menu",
    threadId: agent.id,
    scopeId: "scope-menu",
    runId: agent.runs.at(-1)!.id,
    nodeId: "node-menu",
    parentCheckpointId: null,
    ordinalWithinScope: 1,
    appRunOrdinal: 2,
    ref: "refs/t3/menu",
    status: "ready",
    files: [{ path: "src/Menu.tsx", kind: "modified", additions: 38, deletions: 6 }],
    capturedAt: DateTime.makeUnsafe(NOW),
  } as unknown as OrchestrationV2Checkpoint;
  updateFakeThreads([
    { ...finished(working, "The new menu is ready to try."), checkpoints: [checkpoint] },
  ]);
  await expect
    .element(main.getByRole("group", { name: "38 additions, 6 deletions" }))
    .toBeVisible();
  await expect.element(main.getByText("The new menu is ready to try.")).toBeVisible();
  await expect.element(main.getByText("Running · Test the menu")).not.toBeInTheDocument();
});

it("approves in place, and says so when that fails", async () => {
  let isHeld = true;
  using _environment = installFakeEnvironment([approval("gate", 3)], {
    acceptCommands: true,
    holdCommand: () => isHeld,
  });
  await using _app = await openApp("/");
  await rowOf("gate").click();
  await expect.element(main.getByText("git push origin gate", { exact: true })).toBeVisible();
  const approve = main.getByRole("button", { name: "Approve", exact: true });

  await approve.click();
  await expect.element(approve).toBeDisabled();
  isHeld = false;
  await rejectPendingCommand("The agent has already stopped.");
  await expect.element(main.getByRole("alert")).toHaveTextContent("The agent has already stopped.");
  await expect.element(approve).toBeEnabled();

  await approve.click();
  await expect.element(main.getByRole("alert")).not.toBeInTheDocument();
  // The button leaves with the request, so its focus goes to the row.
  await expect.element(rowOf("gate")).toHaveFocus();
  expect(commandsOf("runtime-request.respond")).toMatchObject([
    { requestId: "request-gate", decision: "accept" },
    { requestId: "request-gate", decision: "accept" },
  ]);
});

it("answers a question in place, by choice or in words, and leaves a longer one to the chat", async () => {
  using _environment = installFakeEnvironment(
    [
      question("paint", ["Blue", "Green"]),
      question("many", ["Blue", "Green"], { multiSelect: true }),
    ],
    { acceptCommands: true },
  );
  await using _app = await openApp("/");

  await rowOf("paint").click();
  await expect
    .element(main.getByRole("heading", { name: "Which color should the button be?" }))
    .toBeVisible();
  await main.getByRole("button", { name: /^Green/ }).click();
  await vi.waitFor(() =>
    expect(commandsOf("runtime-request.respond")).toMatchObject([{ answers: { color: "Green" } }]),
  );
  await replyTo("paint").fill("Dark red");
  await userEvent.keyboard("{Enter}");
  await expect.element(main.getByText("Sent", { exact: true })).toBeVisible();
  expect(commandsOf("runtime-request.respond").at(-1)).toMatchObject({
    requestId: "request-paint",
    answers: { color: "Dark red" },
  });

  await rowOf("many").click();
  await expect.element(main.getByRole("button", { name: /^Green/ })).not.toBeInTheDocument();
  await replyTo("many").fill("Both");
  await userEvent.keyboard("{Enter}");
  await expect.element(main.getByText(/Open the chat to answer/).last()).toBeVisible();
  await expect.element(replyTo("many")).toHaveValue("Both");
  expect(commandsOf("runtime-request.respond")).toHaveLength(2);
  expect(commandsOf("message.dispatch")).toHaveLength(0);
});

it("sends a reply as the thread's own message box does, and keeps its plan mode", async () => {
  const agent = busy("sketch", "Drawing the plan.");
  using _environment = installFakeEnvironment(
    [
      {
        ...agent,
        shell: { ...agent.shell, interactionMode: "plan", runtimeMode: "approval-required" },
      },
    ],
    { acceptCommands: true },
  );
  await using _app = await openApp("/");
  await rowOf("sketch").click();
  const box = replyTo("sketch");
  const drafts = useComposerDraftStore.getState();
  const threadRef = scopeThreadRef(ENVIRONMENT_ID, agent.id);
  drafts.setPrompt(threadRef, "Not sent yet");
  await box.click();
  await userEvent.keyboard("Also the header{Shift>}{Enter}{/Shift}and the footer");
  await expect.element(box).toHaveValue("Also the header\nand the footer");

  const composing = { key: "Enter", bubbles: true, cancelable: true, isComposing: true };
  box.element().dispatchEvent(new KeyboardEvent("keydown", composing));
  expect(commandsOf("message.dispatch")).toHaveLength(0);

  await userEvent.keyboard("{Enter}");
  await expect.element(main.getByText("Sent", { exact: true })).toBeVisible();
  await expect.element(box).toHaveValue("");
  await expect.element(box).toHaveFocus();
  expect(dispatchedCommands()).toMatchObject([
    {
      type: "message.dispatch",
      threadId: "sketch",
      text: "Also the header\nand the footer",
      modelSelection: { instanceId: "codex", model: "gpt-5.4" },
      deliveryIntent: "auto",
      dispatchMode: { type: "start_immediately" },
    },
  ]);
  expect(drafts.getComposerDraft(threadRef)?.prompt).toBe("Not sent yet");
  drafts.setPrompt(threadRef, "");

  await main.getByRole("button", { name: "Stop" }).click();
  await vi.waitFor(() =>
    expect(dispatchedCommands().at(-1)).toMatchObject({ type: "thread.stop" }),
  );
});

it("keeps feedback in chat and consumes a fresh session only on a successful message", async () => {
  const agent = busy("fresh", "Working.");
  using _environment = installFakeEnvironment([agent], { acceptCommands: true });
  await using _app = await openApp("/");
  await rowOf("fresh").click();
  const key = scopedThreadKey(scopeThreadRef(ENVIRONMENT_ID, agent.id));
  armFreshSession(key);
  try {
    const box = replyTo("fresh");
    await box.fill("/feedback private note");
    await userEvent.keyboard("{Enter}");
    expect(dispatchedCommands()).toHaveLength(0);
    await expect.element(main.getByText("This command only works in the chat.")).toBeVisible();
    expect(readFreshSessionArm(key)).toBeDefined();
    await box.fill("Start over");
    await userEvent.keyboard("{Enter}");
    await expect.element(box).toHaveValue("");
    expect(commandsOf("message.dispatch")).toMatchObject([{ freshContext: true }]);
    expect(readFreshSessionArm(key)).toBeUndefined();
  } finally {
    disarmFreshSession(key);
  }
});

it("keeps the text of a reply that failed, also while its row is closed", async () => {
  using _environment = installFakeEnvironment([busy("bridge", "Building the bridge.")]);
  await using _app = await openApp("/");
  await rowOf("bridge").click();
  await replyTo("bridge").fill("Use steel");
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(commandsOf("message.dispatch")).toHaveLength(1));
  await rejectPendingCommand("The server is out of space.");
  await expect.element(main.getByRole("alert")).toHaveTextContent("The server is out of space.");
  await expect.element(replyTo("bridge")).toHaveValue("Use steel");

  await rowOf("bridge").click();
  await expect.element(replyTo("bridge")).not.toBeInTheDocument();
  await rowOf("bridge").click();
  await expect.element(replyTo("bridge")).toHaveValue("Use steel");
});

it("leaves the row, the text and the focus alone while the user types", async () => {
  const [first, writer, last] = [
    busy("first", "On it."),
    busy("writer", "Writing the guide."),
    busy("last", "On it too."),
  ];
  using _environment = installFakeEnvironment([first, writer, last], { acceptCommands: true });
  await page.viewport(1280, 860);
  await using app = await openApp("/");
  const stop = startHome(appAtomRegistry, app.router);
  await rowOf("writer").click();
  const box = replyTo("writer");
  await box.click();
  await userEvent.keyboard("Add a part ab");
  const element = box.element();
  const rows = () =>
    [...document.querySelectorAll("[data-home-thread]")].map((row) =>
      row.getAttribute("data-home-thread")!.split(":").at(-1)!,
    );
  const before = rows();
  const isUntouched = () => {
    expect(rows()).toEqual(before);
    expect(document.activeElement).toBe(element);
    expect(element.isConnected).toBe(true);
  };

  // Another agent stops for the user, which puts it first in the list, and this one finishes.
  const asking = approval("last", 3);
  updateFakeThreads([
    first,
    finished(writer, "The guide now covers Windows as well."),
    { ...last, ...asking, items: [...last.items, asking.items.at(-1)!] },
  ]);
  await expect.element(main.getByText(/Needs approval: git push origin last/)).toBeVisible();
  await expect
    .element(rowOf("writer").getByText("The guide now covers Windows as well."))
    .toBeVisible();
  await expect.element(rowOf("writer").getByText("Finished")).toBeVisible();
  await expect.element(main.getByText(/finished while you were away/)).not.toBeInTheDocument();
  isUntouched();
  await userEvent.keyboard("{ArrowUp}{ArrowDown}out Linux");
  isUntouched();
  await expect.element(box).toHaveValue("Add a part about Linux");
  await userEvent.keyboard("{Enter}");
  await expect.element(box).toHaveValue("");
  expect(commandsOf("message.dispatch")).toMatchObject([{ text: "Add a part about Linux" }]);

  await rowOf("writer").click();
  await expect
    .element(main.getByRole("button", { name: "1 finished while you were away" }))
    .toBeVisible();
  expect(rows()).toEqual(["last", "first", "writer"]);
  stop();
});

it("asks before a reply answers something that came up while it was typed", async () => {
  const agent = busy("pump", "Checking the pump.");
  using _environment = installFakeEnvironment([agent], { acceptCommands: true });
  await using _app = await openApp("/");
  await rowOf("pump").click();
  await replyTo("pump").click();
  await userEvent.keyboard("Check the valve");
  const asking = approval("pump", 1);
  updateFakeThreads([{ ...agent, ...asking, items: [...agent.items, asking.items.at(-1)!] }]);
  await expect.element(main.getByRole("button", { name: "Approve", exact: true })).toBeVisible();
  await expect.element(replyTo("pump")).toHaveFocus();

  await userEvent.keyboard("{Enter}");
  await expect.element(main.getByText(/asked for approval while you were typing/)).toBeVisible();
  expect(dispatchedCommands()).toHaveLength(0);
  await userEvent.keyboard("{Enter}");
  await expect.element(main.getByText("Sent", { exact: true })).toBeVisible();
  expect(dispatchedCommands()).toMatchObject([
    { type: "runtime-request.respond", requestId: "request-pump", decision: "decline" },
    { type: "message.dispatch", text: "Check the valve" },
  ]);
});

it("does not send against a request that changed before the row repainted", async () => {
  const agent = busy("valve", "Checking.");
  using _environment = installFakeEnvironment([agent], { acceptCommands: true });
  await using _app = await openApp("/");
  await rowOf("valve").click();
  const box = replyTo("valve");
  await box.fill("Wait");
  const element = box.element();
  const asking = approval("valve", 1);
  updateFakeThreads([{ ...agent, ...asking, items: [...agent.items, asking.items.at(-1)!] }]);
  element.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  await expect.element(main.getByRole("button", { name: "Approve", exact: true })).toBeVisible();
  await expect.element(main.getByText(/Review it before sending again/)).toBeVisible();
  expect(dispatchedCommands()).toHaveLength(0);
  await expect.element(box).toHaveValue("Wait");
});

it("does not approve a request withdrawn just before the click", async () => {
  using _environment = installFakeEnvironment([approval("gone", 1)], { acceptCommands: true });
  await using _app = await openApp("/");
  await rowOf("gone").click();
  const approve = main.getByRole("button", { name: "Approve", exact: true });
  await expect.element(approve).toBeEnabled();
  const button = approve.element();
  updateFakeThreads([busy("gone", "No approval needed.")]);
  button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  await expect.element(approve).not.toBeInTheDocument();
  expect(dispatchedCommands()).toHaveLength(0);
});

it("offers no answers on a connection that may only read", async () => {
  using _environment = installFakeEnvironment([approval("vault", 3)]);
  await using _app = await openApp("/");
  await using _access = await readOnlyAccess();
  await rowOf("vault").click();
  await expect.element(main.getByText("git push origin vault", { exact: true })).toBeVisible();
  await expect.element(main.getByText("This connection cannot change threads.")).toBeVisible();
  await expect.element(main.getByRole("button", { name: "Approve", exact: true })).toBeDisabled();
  await expect.element(replyTo("vault")).toBeDisabled();
  await expect.element(main.getByRole("button", { name: "Stop" })).not.toBeInTheDocument();
  await expect.element(main.getByRole("button", { name: "Open chat" })).toBeEnabled();
});

it("loads a distant summary when scrolled into view, before opening it", async () => {
  using _environment = installFakeEnvironment(
    Array.from({ length: 21 }, (_, index) => approval(`far${index}x`, 60 - index)),
  );
  await using _app = await openApp("/");
  await expect.element(rowOf("far20x")).toBeInTheDocument();
  await vi.waitFor(() => expect(isThreadLoaded("far19x")).toBe(true));
  expect(isThreadLoaded("far20x")).toBe(false);
  rowOf("far20x").element().scrollIntoView();
  await expect.element(rowOf("far20x").getByText(/git push origin far20x/)).toBeVisible();
  await rowOf("far20x").click();
  await expect.element(main.getByText("git push origin far20x", { exact: true })).toBeVisible();
});

it("loads a finished result in view even with twenty agents ahead of it", async () => {
  using _environment = installFakeEnvironment([
    ...Array.from({ length: 20 }, (_, index) => approval(`ahead${index}`, 60 - index)),
    unread("tail"),
  ]);
  localStorage.removeItem("t3code:home-finished-open:v1");
  await using _app = await openApp("/");
  const result = main.getByRole("button", { name: /^(?!Remove).*Thread tail/ });
  await expect.element(result).toBeInTheDocument();
  result.element().scrollIntoView();
  await expect.element(result.getByText(/Answer 0 for tail/)).toBeVisible();
});

it("takes finished threads off Home, puts them back, and folds them away", async () => {
  using _environment = installFakeEnvironment([unread("docs"), unread("shop")]);
  localStorage.removeItem("t3code:home-removed:v1");
  localStorage.removeItem("t3code:home-finished-open:v1");
  await page.viewport(1280, 860);
  await using app = await openApp("/");
  const docs = main.getByRole("button", { name: /Answer 0 for docs/ });
  const heading = (count: number) =>
    main.getByRole("button", { name: `${count} finished while you were away` });

  await expect.element(docs).toBeVisible();
  await expect.element(docs).toHaveAccessibleName(/Finished/);
  await expect.element(heading(2)).toBeVisible();
  await main.getByRole("button", { name: "Remove Thread docs from Home" }).click();
  await expect.element(docs).not.toBeInTheDocument();
  await expect.element(heading(1)).toBeVisible();
  await expect
    .element(page.getByRole("button", { name: "Home, 1 thread needs you" }))
    .toBeVisible();

  await expect.element(main.getByRole("button", { name: "Undo" })).toHaveFocus();
  await main.getByRole("button", { name: "Undo" }).click();
  await expect.element(docs).toBeVisible();

  await main.getByRole("button", { name: "Clear all" }).click();
  await expect.element(main.getByText("Removed from Home")).toBeVisible();
  await main.getByRole("button", { name: "Undo" }).click();

  await heading(2).click();
  await expect.element(docs).not.toBeInTheDocument();
  await app.router.navigate({ to: "/usage" });
  await expect.element(heading(2)).not.toBeInTheDocument();
  await app.router.navigate({ to: "/" });
  await expect.element(heading(2)).toHaveAttribute("aria-expanded", "false");
  await heading(2).click();
  await expect.element(docs).toBeVisible();
});

it("moves between threads and back to Home from the keyboard", async () => {
  using _environment = installFakeEnvironment([approval("login", 3), approval("billing", 2)]);
  // Wide enough to keep the sidebar on screen.
  await page.viewport(1280, 860);
  await using app = await openApp("/");
  const stop = startHome(appAtomRegistry, app.router);
  const at = () => app.router.state.location.pathname;
  const pressNext = () => userEvent.keyboard("{Control>}{Shift>}U{/Shift}{/Control}");

  await expect.element(main.getByText(/git push origin billing/)).toBeVisible();
  await userEvent.keyboard("{ArrowDown}");
  await expect.element(main.getByRole("button", { name: /Thread login/ })).toHaveFocus();
  await userEvent.keyboard("{ArrowDown}");
  await expect.element(main.getByRole("button", { name: /Thread billing/ })).toHaveFocus();
  const home = at();
  await userEvent.keyboard("{ArrowDown}{ArrowUp}{Enter}");
  await expect.element(replyTo("login")).toBeVisible();
  await expect.element(rowOf("login")).toHaveFocus();
  await userEvent.keyboard("{ArrowDown}");
  await expect.element(rowOf("billing")).toHaveFocus();
  expect(at()).toBe(home);
  await main.getByRole("button", { name: "Open chat" }).click();
  await vi.waitFor(() => expect(at()).toContain("login"));

  await userEvent.keyboard("{Control>}h{/Control}");
  await vi.waitFor(() => expect(at()).toMatch(/^\/draft\//));

  await pressNext();
  await vi.waitFor(() => expect(at()).toContain("login"));
  await pressNext();
  await vi.waitFor(() => expect(at()).toContain("billing"));
  stop();
});

it("leaves its keys to a shortcut the user gave them, and arrows to the rest of the app", async () => {
  using _environment = installFakeEnvironment([approval("login", 3)], {
    keybindings: compileResolvedKeybindingsConfig([
      { key: "ctrl+h", command: "sidebar.toggle", when: "terminalFocus" },
    ]),
  });
  await page.viewport(1280, 860);
  await using app = await openApp("/");
  const stop = startHome(appAtomRegistry, app.router);
  const thread = main.getByRole("button", { name: /Thread login/ });
  const row = page.getByRole("button", { name: "Home, 1 thread needs you" });

  await expect.element(thread).toBeVisible();
  await page.getByLabelText("Search threads", { exact: true }).click();
  await userEvent.keyboard("{ArrowDown}");
  await expect.element(thread).not.toHaveFocus();
  await row.click();
  await userEvent.keyboard("{ArrowDown}{Enter}");
  await main.getByRole("button", { name: "Open chat" }).click();
  await vi.waitFor(() => expect(app.router.state.location.pathname).toContain("login"));
  await userEvent.keyboard("{Control>}h{/Control}");
  expect(app.router.state.location.pathname).toContain("login");
  stop();
});

it("is the page the app opens on, and the sidebar row leads back to it", async () => {
  using _environment = installFakeEnvironment([approval("login", 3)]);
  await page.viewport(1280, 860);
  await using app = await openApp("/");
  const at = () => app.router.state.location.pathname;
  const row = page.getByRole("button", { name: "Home, 1 thread needs you" });

  await vi.waitFor(() => expect(at()).toMatch(/^\/draft\//));
  await expect.element(row).toHaveAttribute("aria-current", "page");
  await main.getByRole("button", { name: /Thread login/ }).click();
  await main.getByRole("button", { name: "Open chat" }).click();
  await vi.waitFor(() => expect(at()).toContain("login"));
  await expect.element(row).not.toHaveAttribute("aria-current");
  await row.click();
  await vi.waitFor(() => expect(at()).toMatch(/^\/draft\//));
});

it("starts a thread from Home, and keeps text left in its message box", async () => {
  using _environment = installFakeEnvironment([approval("login", 3)]);
  await page.viewport(1280, 860);
  await using app = await openApp("/");
  const stop = startHome(appAtomRegistry, app.router);
  const at = () => app.router.state.location.pathname;
  const messageBox = main.getByRole("textbox").first();

  await expect.element(messageBox).toBeVisible();
  await messageBox.click();
  await userEvent.keyboard("Fix the footer");
  // The caret keeps the arrow keys while there is text.
  await userEvent.keyboard("{ArrowDown}");
  await expect.element(messageBox).toHaveFocus();
  await main.getByRole("button", { name: /Thread login/ }).click();
  await main.getByRole("button", { name: "Open chat" }).click();
  await vi.waitFor(() => expect(at()).toContain("login"));
  await userEvent.keyboard("{Control>}h{/Control}");
  await expect.element(messageBox).toHaveTextContent("Fix the footer");
  await expect.element(main.getByRole("button", { name: /Thread login/ })).toBeVisible();
  stop();
});

/** What the faces of these threads show, or null where a thread has its usual icon. */
const moodsOf = (...names: string[]) =>
  names.map(
    (name) =>
      main
        .getByRole("button", { name: new RegExp(`Thread ${name}\\b`) })
        .first()
        .element()
        .querySelector<SVGElement>("[data-mood]")?.dataset.mood ?? null,
  );

it("shows each agent and subagent with a face for its state", async () => {
  using _environment = installFakeEnvironment([
    busy("camera", "The lens works."),
    approval("login", 3),
    unread("report"),
  ]);
  localStorage.removeItem("t3code:thread-faces:v1");
  await using _app = await openApp("/");

  await expect.element(rowOf("camera")).toBeVisible();
  expect(moodsOf("camera", "login", "report")).toEqual(["working", "asks", "done"]);
  await rowOf("camera").click();
  await expect.element(main.getByText("Reviewer progress")).toBeVisible();
  expect(main.element().querySelectorAll('section [data-mood="working"]')).toHaveLength(1);
});

it.each([
  { label: "Working or waiting", moods: ["working", null] },
  { label: "None", moods: [null, null] },
])("shows faces as chosen in the settings: $label", async ({ label, moods }) => {
  using _environment = installFakeEnvironment([
    busy("camera", "The lens works."),
    unread("report"),
  ]);
  localStorage.removeItem("t3code:thread-faces:v1");
  using _storage = { [Symbol.dispose]: () => localStorage.removeItem("t3code:thread-faces:v1") };
  await using app = await openApp("/settings/appearance");

  await page.getByRole("combobox", { name: "Thread faces" }).click();
  await page.getByRole("option", { name: label }).click();
  await app.router.navigate({ to: "/" });
  await expect.element(rowOf("camera")).toBeVisible();
  expect(moodsOf("camera", "report")).toEqual(moods);
});

it("turns Home's background off and on, and keeps the chat's apart", async () => {
  using _environment = installFakeEnvironment([threadWithHistory("docs", 1)]);
  localStorage.removeItem("t3code:home-background:v1");
  localStorage.removeItem("t3code:chat-background:v1");
  await page.viewport(1280, 860);
  await using app = await openApp("/");
  const toggle = main.getByRole("button", { name: "Pixel background" });

  await expect.element(toggle).toHaveAttribute("aria-pressed", "true");
  expect(backdrops()).toHaveLength(1);
  await toggle.click();
  await expect.element(toggle).toHaveAttribute("aria-pressed", "false");
  expect(backdrops()).toHaveLength(0);
  await app.router.navigate({
    to: "/$environmentId/$threadId",
    params: { environmentId: ENVIRONMENT_ID, threadId: "docs" },
  });
  await expect.element(main.getByText(/Answer 0 for docs/)).toBeVisible();
  await expect.element(toggle).toHaveAttribute("aria-pressed", "true");
  // It ends where the message box does, so never behind the messages.
  const composer = main.element().querySelector('[data-chat-composer-overlay="true"]')!;
  await vi.waitFor(() =>
    expect(
      Math.abs(backdrops()[0]!.getBoundingClientRect().top - composer.getBoundingClientRect().top),
    ).toBeLessThanOrEqual(1),
  );
  await app.router.navigate({ to: "/" });
  await expect.element(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.click();
  await expect.element(toggle).toHaveAttribute("aria-pressed", "true");
});

it("turns the background off for this session when the browser cannot store the choice", async () => {
  using _environment = installFakeEnvironment([]);
  localStorage.removeItem("t3code:home-background:v1");
  await page.viewport(1280, 860);
  await using _app = await openApp("/");
  const toggle = main.getByRole("button", { name: "Pixel background" });
  await expect.element(toggle).toHaveAttribute("aria-pressed", "true");

  const setItem = Storage.prototype.setItem;
  using _full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
    this: Storage,
    key,
    value,
  ) {
    if (key === "t3code:home-background:v1") throw new DOMException("Full", "QuotaExceededError");
    setItem.call(this, key, value);
  });
  await toggle.click();
  await expect.element(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.click();
  await expect.element(toggle).toHaveAttribute("aria-pressed", "true");
});

it("leads out of a new thread's page while its worktree is set up", async () => {
  using _environment = installFakeEnvironment([]);
  using _refs = answerRpc(WS_METHODS.vcsListRefs, () =>
    Effect.succeed({
      refs: [],
      isRepo: true,
      hasPrimaryRemote: false,
      nextCursor: null,
      totalCount: 0,
    }),
  );
  using _layoutCommands = answerRpc(WS_METHODS.workspaceLayoutCommands, () =>
    Effect.succeed({ commands: [] }),
  );
  using _launch = answerRpc(ORCHESTRATION_V2_WS_METHODS.launchThread, () => Effect.never);
  const draftId = DraftId.make("draft-home-setup");
  useComposerDraftStore
    .getState()
    .setProjectDraftThreadId(scopeProjectRef(ENVIRONMENT_ID, PROJECT_ID), draftId, {
      threadId: ThreadId.make("thread-home-setup"),
      envMode: "worktree",
      workspaceExplicit: true,
    });
  await page.viewport(1280, 860);
  await using app = await openApp(`/draft/${draftId}`);
  const row = page.getByRole("button", { name: "Home", exact: true });
  await expect.element(row).toHaveAttribute("aria-current", "page");
  await main.getByRole("textbox").first().click();
  await userEvent.keyboard("Fix the footer{Enter}");
  await expect.element(page.getByRole("region", { name: "Worktree setup" })).toBeVisible();
  await expect.element(row).not.toHaveAttribute("aria-current");

  await row.click();
  await expect.element(main.getByRole("heading", { name: "Nothing running" })).toBeVisible();
  await expect.element(row).toHaveAttribute("aria-current", "page");
  expect(app.router.state.location.pathname).not.toContain(draftId);
});
