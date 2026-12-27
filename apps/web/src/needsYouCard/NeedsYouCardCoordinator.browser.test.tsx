import {
  type OrchestrationV2RuntimeRequest,
  type OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import { NodeId, RuntimeRequestId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import type * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";

import "~/components/ChatView";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import {
  answerRpc,
  dispatchedCommands,
  type FakeDriver,
  type FakeThread,
  installFakeEnvironment,
  rejectPendingCommand,
  threadWithHistory,
} from "../../test/fakeEnvironment";
import { openApp } from "../../test/openApp";
import { stubGlobal } from "../../test/render";
import { startNeedsYouCard } from "./NeedsYouCardCoordinator";
import { NEEDS_YOU_CARD_STORAGE_KEY, useNeedsYouCardStatus } from "./needsYouCardSetting";
import type { CardContent } from "./needsYouCard.logic";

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

type SentCard = CardContent & { readonly id: string; readonly position: string | null };

function waiting(name: string, minutesAgo: number, item: Record<string, unknown>): FakeThread {
  const thread = threadWithHistory(name, 1);
  const createdAt = DateTime.makeUnsafe(NOW - minutesAgo * 60_000);
  const id = RuntimeRequestId.make(`request-${name}`);
  const run = thread.runs[0]!;
  const kind = item.type === "user_input_request" ? "user_input" : "command";
  return {
    ...thread,
    runs: [{ ...run, status: "waiting", completedAt: null }],
    shell: {
      status: "waiting",
      activeRunId: run.id,
      pendingRuntimeRequest: { id, kind, createdAt },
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
        ...item,
      } as unknown as OrchestrationV2TurnItem,
    ],
    runtimeRequests: [
      {
        id,
        kind,
        nodeId: NodeId.make(`node-${name}`),
        status: "pending",
        createdAt,
        resolvedAt: null,
        responseCapability: { type: "live" },
      } as unknown as OrchestrationV2RuntimeRequest,
    ],
  };
}
const command = (name: string, minutesAgo: number) =>
  waiting(name, minutesAgo, {
    type: "approval_request",
    requestKind: "command",
    prompt: `git push origin ${name}`,
  });
const question = (name: string, minutesAgo: number) =>
  waiting(name, minutesAgo, {
    type: "user_input_request",
    questions: [
      {
        id: "q",
        header: "Invoices",
        question: "What should happen to old invoices?",
        options: [{ label: "Keep both", description: "Old ones stay readable" }],
      },
    ],
  });

interface HelperState {
  away: boolean;
  running: boolean;
  readonly launches: Array<Record<string, string>>;
  card: SentCard | null;
  readonly click: (action: string, text?: string | null, id?: string) => Promise<void>;
  readonly crash: () => void;
}

/** Stands in for NeedsYou.exe: takes cards, and reports clicks through the pending poll. */
function fakeHelper() {
  let answer: ((event: unknown) => void) | null = null;
  const state: HelperState = {
    away: true,
    running: false,
    launches: [],
    card: null,
    click: async (action: string, text: string | null = null, id = state.card?.id) => {
      await vi.waitFor(() => expect(answer).not.toBeNull());
      const reply = answer!;
      answer = null;
      if (action !== "next" && action !== "previous") state.card = null;
      reply({ card: id, action, text });
    },
    crash: () => {
      state.running = false;
      answer?.(null);
      answer = null;
    },
  };
  const appFetch = globalThis.fetch;
  const parts = [
    stubGlobal("fetch", (async (input: RequestInfo | URL, init?: RequestInit) => {
      const env = state.launches.at(-1);
      const url = String(input instanceof Request ? input.url : input);
      if (!url.startsWith("http://127.0.0.1:") || !url.includes(env?.T3_CARD_PORT ?? "none")) {
        return appFetch(input, init);
      }
      if (!state.running) throw new TypeError("Failed to fetch");
      expect(new Headers(init?.headers).get("x-card-key")).toBe(env!.T3_CARD_KEY);
      const path = new URL(url).pathname;
      if (path === "/quit") state.running = false;
      if (path === "/card") state.card = JSON.parse(String(init?.body)) as SentCard | null;
      const body =
        path === "/events" ? await new Promise<unknown>((resolve) => (answer = resolve)) : {};
      return new Response(JSON.stringify(body));
    }) as typeof fetch),
    answerRpc(WS_METHODS.terminalOpen, (input: { readonly env: Record<string, string> }) =>
      Effect.sync(() => {
        state.launches.push(input.env);
        return {};
      }),
    ),
    answerRpc(WS_METHODS.terminalWrite, (input: { readonly data: string }) =>
      Effect.sync(() => {
        expect(input.data).toBe(".\\NeedsYou.exe\r");
        state.running = true;
      }),
    ),
    answerRpc(WS_METHODS.terminalClose, () => Effect.void),
  ];
  const hasFocus = vi.spyOn(document, "hasFocus").mockImplementation(() => !state.away);
  localStorage.setItem(NEEDS_YOU_CARD_STORAGE_KEY, "true");
  return Object.assign(state, {
    [Symbol.dispose]: () => {
      hasFocus.mockRestore();
      localStorage.removeItem(NEEDS_YOU_CARD_STORAGE_KEY);
      for (const part of parts.toReversed()) part[Symbol.dispose]();
    },
  });
}

async function openWithCard(helper: ReturnType<typeof fakeHelper>) {
  const app = await openApp("/");
  const stop = startNeedsYouCard(appAtomRegistry, app.router);
  await vi.waitFor(() => expect(useNeedsYouCardStatus.getState().status).toBe("on"), 10_000);
  expect(helper.launches.at(-1)!.T3_CARD_KEY).toMatch(/^[0-9a-f]{64}$/);
  return {
    app,
    async [Symbol.asyncDispose]() {
      stop();
      await app[Symbol.asyncDispose]();
    },
  };
}
const WINDOWS = { platform: { os: "windows", arch: "x64" } } as const;
const WAIT = { timeout: 8_000 };

it("shows a waiting approval and sends the clicked answer", async () => {
  using _environment = installFakeEnvironment([command("login", 3)], {
    ...WINDOWS,
    acceptCommands: true,
  });
  using helper = fakeHelper();
  await using _open = await openWithCard(helper);

  await vi.waitFor(
    () =>
      expect(helper.card).toMatchObject({
        did: expect.stringContaining("Answer 0 for"),
        who: "render · Thread login",
        code: "git push origin login",
        position: null,
      }),
    WAIT,
  );
  // A click meant for a card that is gone answers nothing.
  const { id } = helper.card!;
  await helper.click("accept", null, "old");
  expect(dispatchedCommands().filter((sent) => sent.type === "runtime-request.respond")).toEqual(
    [],
  );
  await helper.click("accept", null, id);
  await vi.waitFor(
    () =>
      expect(dispatchedCommands()).toContainEqual(
        expect.objectContaining({
          type: "runtime-request.respond",
          requestId: "request-login",
          decision: "accept",
        }),
      ),
    WAIT,
  );
  expect(helper.card).toBeNull();
});

it("pages between waiting threads, takes a typed answer, and leaves when dismissed", async () => {
  using _environment = installFakeEnvironment([command("login", 3), question("billing", 2)], {
    ...WINDOWS,
    acceptCommands: true,
  });
  using helper = fakeHelper();
  await using _open = await openWithCard(helper);

  await vi.waitFor(() => expect(helper.card?.position).toBe("1 / 2"), WAIT);
  await helper.click("next");
  await vi.waitFor(
    () => expect(helper.card).toMatchObject({ position: "2 / 2", typed: true }),
    WAIT,
  );
  await helper.click("answer", "Archive them");
  await vi.waitFor(
    () =>
      expect(dispatchedCommands()).toContainEqual(
        expect.objectContaining({
          type: "runtime-request.respond",
          requestId: "request-billing",
          answers: { q: "Archive them" },
        }),
      ),
    WAIT,
  );
  await vi.waitFor(
    () => expect(helper.card).toMatchObject({ code: "git push origin login", position: null }),
    WAIT,
  );
  await helper.click("dismiss");
  await helper.click("ignored", null, "none");
  expect(helper.card).toBeNull();
});

it("brings the card back with the reason when an answer fails", async () => {
  using _environment = installFakeEnvironment([command("login", 3)], WINDOWS);
  using helper = fakeHelper();
  await using _open = await openWithCard(helper);

  await vi.waitFor(() => expect(helper.card).not.toBeNull(), WAIT);
  await helper.click("decline");
  await vi.waitFor(
    () => expect(dispatchedCommands().at(-1)?.type).toBe("runtime-request.respond"),
    WAIT,
  );
  await rejectPendingCommand("The agent already stopped");
  await vi.waitFor(() => expect(helper.card?.note).toContain("The agent already stopped"), WAIT);
});

it("hides the card while the user is in the app, and closes the helper when turned off", async () => {
  using _environment = installFakeEnvironment([command("login", 3)], WINDOWS);
  using helper = fakeHelper();
  await using _open = await openWithCard(helper);

  await vi.waitFor(() => expect(helper.card).not.toBeNull(), WAIT);
  helper.away = false;
  window.dispatchEvent(new Event("focus"));
  await vi.waitFor(() => expect(helper.card).toBeNull(), WAIT);
  helper.away = true;
  window.dispatchEvent(new Event("blur"));
  await vi.waitFor(() => expect(helper.card).not.toBeNull(), WAIT);

  helper.crash();
  await vi.waitFor(() => expect(helper.launches).toHaveLength(2), WAIT);
  expect(helper.launches[1]!.T3_CARD_KEY).not.toBe(helper.launches[0]!.T3_CARD_KEY);
  await vi.waitFor(() => expect(helper.card).not.toBeNull(), WAIT);

  localStorage.setItem(NEEDS_YOU_CARD_STORAGE_KEY, "false");
  window.dispatchEvent(new StorageEvent("storage", { key: NEEDS_YOU_CARD_STORAGE_KEY }));
  await vi.waitFor(() => expect(helper.running).toBe(false), WAIT);
  expect(useNeedsYouCardStatus.getState().status).toBe("off");
});
