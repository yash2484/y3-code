import { NodeId, RuntimeRequestId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import type {
  OrchestrationV2RuntimeRequest,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import { compileResolvedKeybindingsConfig } from "@t3tools/shared/keybindings";
import type * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import { page, userEvent } from "vite-plus/test/browser";
import { expect, it, vi } from "vite-plus/test";

import "~/components/ChatView";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import {
  type FakeDriver,
  type FakeThread,
  installFakeEnvironment,
  threadWithHistory,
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

function busy(name: string): FakeThread {
  const thread = threadWithHistory(name, 1);
  const run = thread.runs[0]!;
  const step = (id: string, status: string) => ({ id, text: `Task ${id}`, status });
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
    runs: [{ ...run, status: "running", completedAt: null }],
    shell: { status: "running", activeRunId: run.id },
    plans: [
      {
        id: "plan",
        kind: "todo_list",
        status: "active",
        runId: run.id,
        steps: [step("one", "completed"), step("two", "running"), step("three", "pending")],
      },
    ] as unknown as NonNullable<FakeThread["plans"]>,
    subagents: [
      subagent("Reviewer", "running"),
      subagent("Tester", "completed"),
    ] as unknown as NonNullable<FakeThread["subagents"]>,
  };
}

/** A thread that ended after the user last looked at it. */
function unread(name: string): FakeThread {
  return {
    ...threadWithHistory(name, 1),
    shell: { lastVisitedAt: DateTime.makeUnsafe("2020-01-01T00:00:00.000Z") },
  };
}

const main = page.getByRole("main");

it("shows what agents work on and need, and not idle threads", async () => {
  using _environment = installFakeEnvironment([
    threadWithHistory("idle", 1),
    busy("camera"),
    approval("login", 3),
  ]);
  await using app = await openApp("/home");

  await expect.element(main.getByText("Task two")).toBeVisible();
  await expect.element(main.getByLabelText("Step 2 of 3")).toBeVisible();
  await expect.element(main.getByText("Needs approval: git push origin login")).toBeVisible();
  await expect.element(main.getByText("Thread idle")).not.toBeInTheDocument();

  await expect.element(main.getByText("Reviewer progress")).not.toBeVisible();
  await main.getByRole("button", { name: "1 subagent working" }).click();
  await expect.element(main.getByText("Reviewer progress")).toBeVisible();
  await expect.element(main.getByText("Tester")).not.toBeInTheDocument();

  await main.getByRole("button", { name: /Thread camera/ }).click();
  await vi.waitFor(() => expect(app.router.state.location.pathname).toContain("camera"));
});

it("takes finished threads off Home, puts them back, and folds them away", async () => {
  using _environment = installFakeEnvironment([unread("docs"), unread("shop")]);
  localStorage.removeItem("t3code:home-removed:v1");
  localStorage.removeItem("t3code:home-finished-open:v1");
  await page.viewport(1280, 860);
  await using app = await openApp("/home");
  const docs = main.getByRole("button", { name: /Answer 0 for docs/ });
  const heading = (count: number) =>
    main.getByRole("button", { name: `${count} finished while you were away` });

  await expect.element(docs).toBeVisible();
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
  await app.router.navigate({ to: "/home" });
  await expect.element(heading(2)).toHaveAttribute("aria-expanded", "false");
  await heading(2).click();
  await expect.element(docs).toBeVisible();
});

it("moves between threads and back to Home from the keyboard", async () => {
  using _environment = installFakeEnvironment([approval("login", 3), approval("billing", 2)]);
  // Wide enough to keep the sidebar on screen.
  await page.viewport(1280, 860);
  await using app = await openApp("/home");
  const stop = startHome(appAtomRegistry, app.router);
  const at = () => app.router.state.location.pathname;
  const pressNext = () => userEvent.keyboard("{Control>}{Shift>}U{/Shift}{/Control}");

  await expect.element(main.getByText(/git push origin billing/)).toBeVisible();
  await userEvent.keyboard("{ArrowDown}");
  await expect.element(main.getByRole("button", { name: /Thread login/ })).toHaveFocus();
  await userEvent.keyboard("{ArrowDown}");
  await expect.element(main.getByRole("button", { name: /Thread billing/ })).toHaveFocus();
  await userEvent.keyboard("{ArrowDown}{ArrowUp}{Enter}");
  await vi.waitFor(() => expect(at()).toContain("login"));

  await userEvent.keyboard("{Control>}h{/Control}");
  await vi.waitFor(() => expect(at()).toBe("/home"));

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
  await using app = await openApp("/home");
  const stop = startHome(appAtomRegistry, app.router);
  const thread = main.getByRole("button", { name: /Thread login/ });
  const row = page.getByRole("button", { name: "Home, 1 thread needs you" });

  await expect.element(thread).toBeVisible();
  await page.getByLabelText("Search threads", { exact: true }).click();
  await userEvent.keyboard("{ArrowDown}");
  await expect.element(thread).not.toHaveFocus();
  await row.click();
  await userEvent.keyboard("{ArrowDown}{Enter}");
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

  await vi.waitFor(() => expect(at()).toBe("/home"));
  await expect.element(row).toHaveAttribute("aria-current", "page");
  await main.getByRole("button", { name: /Thread login/ }).click();
  await vi.waitFor(() => expect(at()).toContain("login"));
  await expect.element(row).not.toHaveAttribute("aria-current");
  await row.click();
  await vi.waitFor(() => expect(at()).toBe("/home"));
});
