import { WS_METHODS } from "@t3tools/contracts/rpc";
import { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import type * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { page, userEvent } from "vite-plus/test/browser";
import { expect, it, vi } from "vite-plus/test";

import "~/components/ChatView";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import {
  answerRpc,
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
const FOLDERS_KEY = "t3code:updates-folders:v1";
const DISMISSED_KEY = "t3code:updates-dismissed:v1";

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
  };
}

/** Follows two folders: the project's own, and one inside it that is not a project. */
function follow(root: string, notes: Record<string, string>) {
  localStorage.setItem(
    FOLDERS_KEY,
    JSON.stringify({
      since: 8_000_000_000_000,
      added: Object.fromEntries(Object.keys(notes).map((path) => [path, path])),
      hidden: {},
    }),
  );
  const files = answerRpc(WS_METHODS.projectsReadFile, (input: { readonly cwd: string }) => {
    const contents = notes[input.cwd] ?? "";
    return Effect.succeed({
      relativePath: "PROGRESS.md",
      contents,
      byteLength: contents.length,
      truncated: false,
      exists: contents !== "",
    });
  });
  return {
    root,
    [Symbol.dispose]: () => {
      files[Symbol.dispose]();
      localStorage.removeItem(FOLDERS_KEY);
      localStorage.removeItem(DISMISSED_KEY);
    },
  };
}

it("shows what each project needs, then where it was left, and remembers a dismissal", async () => {
  using _environment = installFakeEnvironment([approval("login", 3)]);
  using _notes = follow("/workspace", {
    "/workspace/render": "",
    "/workspace/render/site":
      "Now: Home page is built\nNext: Try it on a phone\nWaiting on you: Decide the merge",
  });
  await using app = await openApp("/updates");

  await expect.element(page.getByRole("heading", { name: "site" })).toBeVisible();
  await expect.element(page.getByText("Home page is built")).toBeVisible();
  await expect.element(page.getByText("Try it on a phone")).toBeVisible();
  await expect.element(page.getByText("2 things need you")).toBeVisible();
  // A stopped agent comes before a decision in the notes.
  const headings = page.getByRole("heading", { level: 2 }).elements();
  const siteAt = headings.findIndex((heading) => heading.textContent === "site");
  expect(siteAt).toBe(headings.length - 1);

  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect.element(page.getByText("Decide the merge")).not.toBeInTheDocument();
  await expect.element(page.getByText("1 thing needs you")).toBeVisible();
  expect(localStorage.getItem(DISMISSED_KEY)).toContain("Decide the merge");

  await page.getByRole("button", { name: "Open thread" }).click();
  await vi.waitFor(() => expect(app.router.state.location.pathname).toContain("login"));
});

it("starts a thread that knows where the notes are", async () => {
  using _environment = installFakeEnvironment([]);
  using _notes = follow("/workspace", {
    "/workspace/render/site": "Now: Home page is built\nNext: nothing\nWaiting on you: nothing",
  });
  await using _app = await openApp("/updates");

  await expect.element(page.getByText("Nothing needs you")).toBeVisible();
  await page.getByRole("button", { name: "New thread with these notes" }).click();
  await expect
    .element(page.getByTestId("composer-editor"))
    .toHaveTextContent(
      "Continue work on site in /workspace/render/site. Read PROGRESS.md there first, then tell me where things stand and what you suggest doing next.",
    );
});

it("steps through waiting threads with the shortcut, from anywhere", async () => {
  using _environment = installFakeEnvironment([approval("login", 3), approval("billing", 2)]);
  // Wide enough to keep the sidebar, and its Updates button, on screen.
  await page.viewport(1280, 860);
  await using app = await openApp("/updates");
  const stop = startUpdates(appAtomRegistry, app.router);
  const at = () => app.router.state.location.pathname;
  const press = () => userEvent.keyboard("{Control>}{Shift>}U{/Shift}{/Control}");

  await expect.element(page.getByText("2 things need you")).toBeVisible();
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
