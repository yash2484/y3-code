// Threads whose agents work, ask or have ended, for tests that open the whole app.
import { AuthOrchestrationOperateScope, AuthOrchestrationReadScope } from "@t3tools/contracts/auth";
import { NodeId, RuntimeRequestId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import type {
  OrchestrationV2RuntimeRequest,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import { expect, vi } from "vite-plus/test";

import { appAtomRegistry } from "~/rpc/atomRegistry";
import { environmentSession, readEnvironmentScope } from "~/state/session";
import {
  ENVIRONMENT_ID,
  type FakeThread,
  setFakeScopes,
  threadWithHistory,
} from "./fakeEnvironment";

export const NOW = Date.parse("2026-03-17T20:00:00.000Z");

export function approval(name: string, minutesAgo: number): FakeThread {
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
export function question(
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
export function busy(name: string, note?: string): FakeThread {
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
export function unread(name: string): FakeThread {
  return {
    ...threadWithHistory(name, 1),
    shell: { lastVisitedAt: DateTime.makeUnsafe("2020-01-01T00:00:00.000Z") },
  };
}

/** The same agent after its run ended with this answer, which the user has not read. */
export function finished(thread: FakeThread, answer: string): FakeThread {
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
export const tool = (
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
export async function readOnlyAccess(): Promise<AsyncDisposable> {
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
