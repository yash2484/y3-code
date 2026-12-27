import { NodeId, RuntimeRequestId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import type {
  OrchestrationV2RuntimeRequest,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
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
import { startUpdates } from "./updatesState";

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

it("shows what each open thread is up to, the ones that need the user first", async () => {
  using _environment = installFakeEnvironment([
    threadWithHistory("docs", 1),
    { ...threadWithHistory("old", 1), shell: { settledOverride: "settled" } },
    approval("login", 3),
  ]);
  await using app = await openApp("/updates");
  const main = page.getByRole("main");

  await expect.element(main.getByText("1 thread needs you")).toBeVisible();
  await expect.element(main.getByText("Needs approval")).toBeVisible();
  await expect.element(main.getByText("git push origin login")).toBeVisible();
  await expect.element(main.getByText(/^Answer 0 for docs\./)).toBeVisible();
  const headings = main.getByRole("heading", { level: 2 }).elements();
  expect(headings.map((heading) => heading.textContent)).toEqual([
    "Needs you",
    "Open, nothing new",
  ]);
  await expect.element(main.getByText("Thread old")).not.toBeInTheDocument();

  await main.getByRole("button", { name: /Thread docs/ }).click();
  await vi.waitFor(() => expect(app.router.state.location.pathname).toContain("docs"));
});

it("steps through waiting threads with the shortcut, from anywhere", async () => {
  using _environment = installFakeEnvironment([approval("login", 3), approval("billing", 2)]);
  // Wide enough to keep the sidebar, and its Updates button, on screen.
  await page.viewport(1280, 860);
  await using app = await openApp("/updates");
  const stop = startUpdates(appAtomRegistry, app.router);
  const at = () => app.router.state.location.pathname;
  const press = () => userEvent.keyboard("{Control>}{Shift>}U{/Shift}{/Control}");

  await expect.element(page.getByRole("main").getByText("2 threads need you")).toBeVisible();
  await press();
  await vi.waitFor(() => expect(at()).toContain("login"));
  await expect
    .element(page.getByRole("button", { name: "Updates, 2 threads need you" }))
    .toBeVisible();
  await press();
  await vi.waitFor(() => expect(at()).toContain("billing"));
  await press();
  await vi.waitFor(() => expect(at()).toContain("login"));
  stop();
});

it("is the page the app opens on, and the sidebar row leads back to it", async () => {
  using _environment = installFakeEnvironment([approval("login", 3), threadWithHistory("docs", 1)]);
  await page.viewport(1280, 860);
  await using app = await openApp("/");
  const at = () => app.router.state.location.pathname;
  const row = page.getByRole("button", { name: "Updates, 1 thread needs you" });

  await vi.waitFor(() => expect(at()).toBe("/updates"));
  await expect.element(row).toHaveAttribute("aria-current", "page");
  await page
    .getByRole("main")
    .getByRole("button", { name: /Thread docs/ })
    .click();
  await vi.waitFor(() => expect(at()).toContain("docs"));
  await expect.element(row).not.toHaveAttribute("aria-current");
  await row.click();
  await vi.waitFor(() => expect(at()).toBe("/updates"));
});
