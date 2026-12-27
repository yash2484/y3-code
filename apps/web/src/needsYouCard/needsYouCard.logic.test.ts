import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { presentThreadShell } from "@t3tools/client-runtime/state/models";
import type { PendingThreadRequests } from "@t3tools/client-runtime/state/thread-requests";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2ThreadShell } from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import { mSource } from "gt-react";
import { describe, expect, it } from "vite-plus/test";

import {
  buildNeedsYouCard,
  collectNeedsYouItems,
  createNeedsYouDeck,
  REMIND_LATER_MS,
} from "./needsYouCard.logic";

const NOW = Date.parse("2026-12-27T12:00:00.000Z");
const time = (minutesAgo: number) => DateTime.makeUnsafe(NOW - minutesAgo * 60_000);

function thread(id: string, changes: Record<string, unknown> = {}): EnvironmentThreadShell {
  const raw = {
    id,
    projectId: "project",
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
    latestRunId: `run-${id}`,
    activeRunId: null,
    status: "running",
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
    ...changes,
  };
  return presentThreadShell(
    EnvironmentId.make("env"),
    raw as unknown as OrchestrationV2ThreadShell,
    null,
  );
}
const asks = (id: string, kind: string, minutesAgo = 1, extra: Record<string, unknown> = {}) =>
  thread(id, {
    status: "waiting",
    pendingRuntimeRequest: { id: `request-${id}`, kind, createdAt: time(minutesAgo) },
    ...extra,
  });
const failed = (id: string, minutesAgo: number, extra: Record<string, unknown> = {}) =>
  thread(id, {
    status: "failed",
    latestRunCompletedAt: time(minutesAgo),
    lastError: "Connection to the provider was lost",
    lastErrorClass: "provider_error",
    ...extra,
  });
const collect = (threads: ReadonlyArray<EnvironmentThreadShell>, since = NOW - 30 * 60_000) =>
  collectNeedsYouItems(threads, { since, now: NOW });

const approval = (changes: Record<string, unknown> = {}) =>
  ({
    approvals: [
      {
        requestId: "request-a",
        requestKind: "command",
        createdAt: "2026-12-27T11:59:00.000Z",
        detail: "git push origin feature/login",
        responseCapability: "live",
        ...changes,
      },
    ],
    userInputs: [],
  }) as unknown as PendingThreadRequests;
const question = (changes: Record<string, unknown> = {}, request: Record<string, unknown> = {}) =>
  ({
    approvals: [],
    userInputs: [
      {
        requestId: "request-a",
        createdAt: "2026-12-27T11:59:00.000Z",
        responseCapability: "live",
        dismissible: false,
        questions: [
          {
            id: "q",
            header: "Invoices",
            question: "What should happen to old invoices?",
            multiSelect: false,
            options: [
              { label: "Keep both", description: "Old ones stay readable" },
              { label: "Move them", description: "Convert them", value: "move" },
            ],
            ...changes,
          },
        ],
        ...request,
      },
    ],
  }) as unknown as PendingThreadRequests;
const build = (
  shell: EnvironmentThreadShell,
  requests: PendingThreadRequests | null,
  options: { canOperate?: boolean; error?: string } = {},
) =>
  buildNeedsYouCard({
    item: collect([shell])[0]!,
    projectTitle: "my-app",
    requests,
    canOperate: options.canOperate ?? true,
    error: options.error ?? null,
    m: mSource,
  });
const ids = (card: ReturnType<typeof build>) => card.content.actions.map((action) => action.id);

describe("collectNeedsYouItems", () => {
  it("lists only threads that wait on the user, longest wait first", () => {
    const items = collect([
      thread("working"),
      thread("done", { status: "completed", latestRunCompletedAt: time(1) }),
      failed("error", 3),
      asks("a", "command", 1),
      asks("q", "user_input", 9),
    ]);
    expect(items.map((item) => [item.thread.id, item.kind])).toEqual([
      ["q", "question"],
      ["error", "failed"],
      ["a", "approval"],
    ]);
  });

  it("leaves out old, seen, settled, snoozed and archived threads", () => {
    expect(
      collect([
        failed("old", 45),
        failed("seen", 3, { lastVisitedAt: time(1) }),
        asks("settled", "command", 1, { settledOverride: "settled" }),
        asks("archived", "command", 1, { archivedAt: time(1) }),
        failed("snoozed", 3, { snoozedUntil: time(-60), snoozedAt: time(2) }),
      ]),
    ).toEqual([]);
  });

  it("sends secrets to the chat instead of asking for them on the card", () => {
    const secret = asks("a", "user_input", 1, {
      pendingRuntimeRequest: {
        id: "request-a",
        kind: "user_input",
        createdAt: time(1),
        userOnly: true,
      },
    });
    const card = build(secret, question());
    expect(card.content.typed).toBe(false);
    expect(ids(card)).toEqual(["open"]);
  });
});

describe("buildNeedsYouCard", () => {
  it("offers the approval choices with the whole command", () => {
    const card = build(asks("a", "command"), approval());
    expect(card.content).toMatchObject({
      who: "my-app · Thread a",
      ask: "Run this command?",
      code: "git push origin feature/login",
    });
    expect(ids(card)).toEqual(["accept", "decline", "acceptForSession", "cancel"]);
    expect(card.answer("accept", null)).toEqual({
      type: "approval",
      requestId: "request-a",
      decision: "accept",
    });
    expect(card.answer("acceptAlways", null)).toBeNull();
  });

  it.each([
    ["a command too long to show in full", approval({ detail: "x".repeat(2_001) })],
    ["a request without details", approval({ detail: undefined })],
    ["details that never loaded", null],
    ["an agent that is gone", approval({ responseCapability: "not_resumable" })],
    ["another request than the thread's current one", approval({ requestId: "request-b" })],
  ])("only opens the chat for %s", (_name, requests) => {
    const card = build(asks("a", "command"), requests);
    expect(ids(card)).toEqual(["open"]);
    expect(card.answer("accept", null)).toBeNull();
  });

  it("names invisible characters in a command", () => {
    const card = build(asks("a", "command"), approval({ detail: "rm \u202Efile" }));
    expect(card.content.code).toBe("rm [U+202E]file");
  });

  it("leaves choices with a warning or a lasting effect to the chat", () => {
    const card = build(
      asks("a", "command"),
      approval({
        options: [
          { decision: "accept", label: "Allow once" },
          { decision: "decline", label: "No" },
          { decision: "acceptForSession", label: "Allow all", warning: "Runs anything" },
          { decision: "acceptAlways", label: "Always", scope: "project" },
        ],
      }),
    );
    expect(ids(card)).toEqual(["accept", "decline"]);
    expect(card.answer("acceptForSession", null)).toBeNull();
  });

  it("answers a question by option or by typing", () => {
    const card = build(asks("a", "user_input"), question());
    expect(card.content).toMatchObject({ ask: "What should happen to old invoices?", typed: true });
    expect(card.answer("option-0", null)).toMatchObject({ answers: { q: "Keep both" } });
    expect(card.answer("option-1", null)).toMatchObject({ answers: { q: "move" } });
    expect(card.answer("answer", "  Archive them ")).toMatchObject({
      answers: { q: "Archive them" },
    });
    expect(card.answer("answer", "   ")).toBeNull();
    expect(card.answer("option-7", null)).toBeNull();
  });

  it("refuses typed text the question does not take", () => {
    const card = build(asks("a", "user_input"), question({ allowCustomAnswer: false }));
    expect(card.content.typed).toBe(false);
    expect(card.answer("answer", "anything")).toBeNull();
  });

  it("opens the chat for a question with several choices", () => {
    expect(ids(build(asks("a", "user_input"), question({ multiSelect: true })))).toEqual(["open"]);
  });

  it("offers to continue after an error, unless this page may only read", () => {
    const card = build(failed("a", 2), null);
    expect(card.content.code).toBe("Connection to the provider was lost");
    expect(card.answer("continue", null)).toEqual({ type: "continue" });
    expect(ids(build(failed("a", 2), null, { canOperate: false }))).toEqual(["open"]);
  });

  it("does not offer to continue past a usage limit", () => {
    expect(ids(build(failed("a", 2, { lastErrorClass: "usage_limit" }), null))).toEqual(["open"]);
  });

  it("shows the agent's last words without markup, and never the user's own", () => {
    const say = (role: string, text: string) =>
      build(
        asks("a", "command", 1, {
          latestVisibleMessage: { id: "m", role, text, updatedAt: time(1) },
        }),
        approval(),
      ).content.did;
    expect(say("assistant", "## Done\n\n**Fixed** the [loop](x.ts).\n```\ncode\n```")).toBe(
      "Done\nFixed the loop.",
    );
    expect(say("user", "please push")).toBe("");
  });

  it("says why an answer did not go through", () => {
    expect(build(asks("a", "command"), approval(), { error: "Not sent" }).content.note).toBe(
      "Not sent",
    );
  });
});

describe("createNeedsYouDeck", () => {
  const items = collect([asks("a", "command", 3), asks("b", "command", 2)]);
  const [a, b] = items;

  it("keeps the card on screen when an older ask joins", () => {
    const deck = createNeedsYouDeck();
    expect(deck.current([b!], NOW)).toMatchObject({ item: b, index: 0, count: 1 });
    expect(deck.current(items, NOW)).toMatchObject({ item: b, index: 1, count: 2 });
  });

  it("keeps a dismissed ask away, but not the thread's next one", () => {
    const deck = createNeedsYouDeck();
    deck.dismiss(a!.key);
    expect(deck.current([a!], NOW)).toBeNull();
    const next = asks("a", "command", 1, {
      pendingRuntimeRequest: { id: "request-2", kind: "command", createdAt: time(1) },
    });
    expect(deck.current(collect([next]), NOW)?.count).toBe(1);
  });

  it("brings a postponed ask back after ten minutes", () => {
    const deck = createNeedsYouDeck();
    deck.remindLater(a!.key, NOW);
    expect(deck.current([a!], NOW + REMIND_LATER_MS - 1)).toBeNull();
    expect(deck.nextReminder(NOW)).toBe(NOW + REMIND_LATER_MS);
    expect(deck.current([a!], NOW + REMIND_LATER_MS)?.item).toBe(a);
  });
});
