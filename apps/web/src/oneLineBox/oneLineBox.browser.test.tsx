import type * as Context from "effect/Context";
import { page, userEvent } from "vite-plus/test/browser";
import { expect, it, vi } from "vite-plus/test";

import "~/index.css";
import "~/components/ChatView";
import {
  CODEX_PROVIDER,
  ENVIRONMENT_ID,
  type FakeDriver,
  type FakeThread,
  installFakeEnvironment,
  setFakeCheckouts,
  threadWithHistory,
} from "../../test/fakeEnvironment";
import { approval } from "../../test/fakeAgents";
import { openApp } from "../../test/openApp";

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

async function openChat(thread: FakeThread, provider: typeof CODEX_PROVIDER = CODEX_PROVIDER) {
  await page.viewport(1280, 860);
  localStorage.removeItem("t3code:one-line-box:v1");
  const environment = installFakeEnvironment([thread], {
    acceptCommands: true,
    providers: [provider],
  });
  const app = await openApp(`/${ENVIRONMENT_ID}/${thread.id}`);
  return {
    async [Symbol.asyncDispose]() {
      await app[Symbol.asyncDispose]();
      environment[Symbol.dispose]();
    },
  };
}
const surface = () =>
  document.querySelector<HTMLElement>('[data-chat-composer-main-surface="true"]')!;
const row = () => document.querySelector<HTMLElement>('[data-slot="composer-context-strip"]');
const height = () => Math.round(surface().getBoundingClientRect().height);
const text = page.getByTestId("composer-editor");
const clear = () => userEvent.keyboard("{Control>}a{/Control}{Backspace}");

it("starts as one line, grows with the text and shrinks again", async () => {
  await using _app = await openChat(threadWithHistory("grows", 1));
  await userEvent.click(text);
  await clear();
  await vi.waitFor(() => expect(height()).toBeLessThan(56));
  const oneLine = height();
  await userEvent.keyboard("First{Shift>}{Enter}{/Shift}second");
  await vi.waitFor(() => expect(height()).toBeGreaterThan(oneLine + 15));
  // The text keeps its place, so the first line does not reflow.
  expect(text.element().textContent).toContain("First");
  await clear();
  await vi.waitFor(() => expect(height()).toBe(oneLine));
});

it("puts the model, permissions and branch in the row below", async () => {
  using _git = setFakeCheckouts({
    "/workspace/render": { branch: "main", insertions: 0, deletions: 0 },
  });
  await using _app = await openChat(threadWithHistory("settings", 1));
  await vi.waitFor(() => expect(row()?.textContent).toContain("GPT-5.4"));
  const settings = page.elementLocator(row()!);
  await expect.element(settings.getByRole("button", { name: /^Permissions/ })).toBeVisible();
  await expect.element(settings.getByText("main")).toBeVisible();
  expect(surface().textContent).not.toContain("GPT-5.4");
  // The controls still belong to this box: the picker opens from its new place.
  await userEvent.click(settings.getByRole("button", { name: /GPT-5\.4/ }));
  await expect
    .element(page.getByRole("dialog").or(page.getByRole("listbox")).first())
    .toBeVisible();
  await userEvent.keyboard("{Escape}");
});

it("shows a whole voice error above the box", async () => {
  // Kept as a file, so no speech model is needed.
  localStorage.setItem("t3code:voice-raw-audio:v1", "true");
  const { mediaDevices } = navigator;
  const { getUserMedia } = mediaDevices;
  mediaDevices.getUserMedia = () => Promise.reject(new DOMException("", "NotFoundError"));
  using _restore = {
    [Symbol.dispose]() {
      mediaDevices.getUserMedia = getUserMedia;
      localStorage.removeItem("t3code:voice-raw-audio:v1");
    },
  };
  const hears = CODEX_PROVIDER.models.map((model) => ({ ...model, supportsAudioInput: true }));
  await using _app = await openChat(threadWithHistory("voice", 12), {
    ...CODEX_PROVIDER,
    models: hears,
  });
  await userEvent.click(
    page.elementLocator(surface()).getByRole("button", { name: "Record audio" }),
  );
  const dismiss = page.getByRole("button", { name: "Dismiss voice input error" });
  await expect.element(dismiss).toBeVisible();
  const notice = dismiss.element().closest(".shadow-lg")!;
  const message = notice.querySelector<HTMLElement>("span[tabindex]")!;
  expect(message.clientWidth).toBeGreaterThan(50);
  const edges = notice.getBoundingClientRect();
  const box = surface().getBoundingClientRect();
  expect(edges.bottom).toBeLessThanOrEqual(box.top + 1);
  expect(edges.right).toBeLessThanOrEqual(box.right);
  for (const button of notice.querySelectorAll("button")) {
    expect(button.getBoundingClientRect().right).toBeLessThanOrEqual(edges.right);
  }
  // Scrolled up, the button that leads back to the end sits between the box and the notice.
  await userEvent.wheel(page.getByText("voice: question 11"), { delta: { y: -900 } });
  const toEnd = page.getByRole("button", { name: "Scroll to end" });
  await expect.element(toEnd).toBeVisible();
  await vi.waitFor(() =>
    expect(notice.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      toEnd.element().getBoundingClientRect().top,
    ),
  );
});

it("is tall while an approval waits", async () => {
  await using _app = await openChat(approval("asks", 3));
  await vi.waitFor(() => expect(height()).toBeGreaterThan(90));
});

it("is tall with the switch off", async () => {
  await using _app = await openChat(threadWithHistory("off", 1));
  await vi.waitFor(() => expect(height()).toBeLessThan(56));
  localStorage.setItem("t3code:one-line-box:v1", "false");
  window.dispatchEvent(new StorageEvent("storage", { key: "t3code:one-line-box:v1" }));
  await vi.waitFor(() => expect(height()).toBeGreaterThan(90));
  expect(surface().textContent).toContain("GPT-5.4");
  localStorage.removeItem("t3code:one-line-box:v1");
});
