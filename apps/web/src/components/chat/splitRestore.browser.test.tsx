import type * as Context from "effect/Context";
import { page } from "vite-plus/test/browser";
import { expect, it, vi } from "vite-plus/test";

import "~/index.css";
import "~/components/ChatView";
import {
  type FakeDriver,
  installFakeEnvironment,
  threadWithHistory,
} from "../../../test/fakeEnvironment";
import { openApp } from "../../../test/openApp";

// What the app saved before it closed. It is read once, as the app's code loads.
vi.hoisted(() => {
  const [one, two] = ["environment-render:one", "environment-render:two"];
  localStorage.setItem("t3code:thread-split:v1", JSON.stringify([one, two, one, two]));
  localStorage.setItem("t3code:thread-split-shown:v1", two!);
  localStorage.setItem(
    "t3code:thread-split-sizes:v1",
    JSON.stringify({ column: [30, 30], row: [50, 50] }),
  );
});

// The socket is the only fake layer, as in the other tests that open the whole app.
// oxlint-disable-next-line t3code/no-mock-soup-in-tests -- openApp has no other way to take a fake connection.
vi.mock(
  "../../../../../packages/client-runtime/src/connection/driver.ts",
  async (importOriginal) => {
    const [actual, { fakeDriver }, Layer] = await Promise.all([
      importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
      import("../../../test/fakeEnvironment"),
      import("effect/Layer"),
    ]);
    return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
  },
);

it("opens the split that was on screen when the app closed, instead of Home", async () => {
  await page.viewport(1360, 900);
  using _environment = installFakeEnvironment(
    ["one", "two"].map((name) => threadWithHistory(name, 1)),
  );
  await using _app = await openApp("/");
  await vi.waitFor(() =>
    expect(document.querySelectorAll("[data-split-pane-header]")).toHaveLength(2),
  );
  expect(document.querySelector("[data-home]")).toBeNull();
  const active = document.querySelector('[data-split-pane-header="active"]')!;
  expect(active.textContent).toContain("Thread two");
  const grid = document.querySelector("[data-thread-split-main]")!.getBoundingClientRect();
  const pane = active.closest("[data-split-pane]")!.getBoundingClientRect();
  expect(Math.round((pane.width / grid.width) * 100)).toBe(70);
});
