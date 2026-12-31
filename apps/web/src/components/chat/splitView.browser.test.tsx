import {
  scopedThreadKey,
  scopeProjectRef,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import { ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  ORCHESTRATION_V2_WS_METHODS,
  OrchestrationV2ThreadLaunchError,
  type OrchestrationV2ThreadLaunchInput,
} from "@t3tools/contracts/orchestrationV2";
import type * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import { page, userEvent } from "vite-plus/test/browser";
import { expect, it, vi } from "vite-plus/test";

import "~/index.css";
import "~/components/ChatView";
import { DraftId, useComposerDraftStore } from "~/composerDraftStore";
import { __setClientSettingsForTests, getClientSettings } from "~/hooks/useSettings";
import { discardComposerDraft } from "~/lib/discardComposerDraft";
import { EVEN_SPLIT_LINES } from "~/threadSplit";
import { exitSplit, readPaneAfterDraft, setSplitLines, splitWith } from "~/threadSplitStore";
import { approval, busy } from "../../../test/fakeAgents";
import {
  answerRpc,
  CODEX_PROVIDER,
  dispatchedCommands,
  ENVIRONMENT_ID,
  type FakeDriver,
  type FakeThread,
  installFakeEnvironment,
  PROJECT_ID,
  threadWithHistory,
  updateFakeThreads,
} from "../../../test/fakeEnvironment";
import { openApp } from "../../../test/openApp";
import { act } from "../../../test/render";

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

const refOf = (name: string) => scopeThreadRef(ENVIRONMENT_ID, ThreadId.make(name));
const keyOf = (name: string) => scopedThreadKey(refOf(name));
const find = (selector: string) => document.querySelector<HTMLElement>(selector);
const get = (selector: string) => {
  const element = find(selector);
  if (!element) throw new Error(`Nothing on the page matches ${selector}`);
  return element;
};
const rowOf = (name: string) => get(`[data-sidebar-row="${keyOf(name)}"]`);
const paneOf = (name: string) => get(`[data-split-pane="${keyOf(name)}"]`);
const paneHeaders = () => [...document.querySelectorAll("[data-split-pane-header]")];
const group = page.getByRole("group", { name: "Split view" });
const inPane = (name: string) => page.elementLocator(paneOf(name));
const messageBoxIn = (name: string) =>
  paneOf(name).querySelector<HTMLElement>('[data-workspace-area="composer"] [contenteditable]');

/** Which half of the grid each pane fills, as `left/top/width/height name`, in reading order. */
function layout() {
  const grid = get("[data-thread-split-main]").getBoundingClientRect();
  const half = (value: number, size: number) => Math.round((value / size) * 2);
  return [...document.querySelectorAll<HTMLElement>("[data-split-pane]")]
    .map((pane) => {
      const box = pane.getBoundingClientRect();
      const place = [
        half(box.top - grid.top, grid.height),
        half(box.left - grid.left, grid.width),
        half(box.width, grid.width),
        half(box.height, grid.height),
      ].join("");
      return `${place} ${pane.dataset.splitPane?.split(":").at(-1)}`;
    })
    .sort();
}
const showsLayout = (...panes: string[]) => vi.waitFor(() => expect(layout()).toEqual(panes));
const activePane = () => get("[data-thread-split-main]").dataset.threadSplitMain?.split(":").at(-1);

/** Opens a thread, or Home without one, with nothing left over from another test. */
async function openAt(
  name: string | null,
  threads: readonly FakeThread[],
  options?: Parameters<typeof installFakeEnvironment>[1],
) {
  await page.viewport(1360, 900);
  const environment = installFakeEnvironment([...threads], {
    acceptCommands: true,
    ...options,
  });
  const app = await openApp(name === null ? "/" : `/${ENVIRONMENT_ID}/${name}`, () =>
    __setClientSettingsForTests({
      ...getClientSettings(),
      sidebarWorkingShelfEnabled: false,
      confirmThreadDelete: false,
    }),
  );
  await vi.waitFor(() => rowOf(threads[0]!.id));
  if (name !== null) await vi.waitFor(() => paneOf(name));
  return {
    ...app,
    async [Symbol.asyncDispose]() {
      await app[Symbol.asyncDispose]();
      environment[Symbol.dispose]();
      exitSplit();
      setSplitLines(EVEN_SPLIT_LINES);
    },
  };
}
const quiet = (...names: string[]) => names.map((name) => threadWithHistory(name, 1));

/** Drags by the document, as a mouse does: to a place in a pane, from 0 to 1 across it. */
async function drag(from: HTMLElement, onto: string, x: number, y: number) {
  const start = from.getBoundingClientRect();
  const pane = paneOf(onto).getBoundingClientRect();
  const end = { x: pane.x + pane.width * x, y: pane.y + pane.height * y };
  const pointer = (type: string, at: { x: number; y: number }, buttons: number) =>
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      isPrimary: true,
      pointerId: 1,
      button: 0,
      buttons,
      clientX: at.x,
      clientY: at.y,
    });
  const origin = { x: start.x + 60, y: start.y + start.height / 2 };
  await act(() => {
    const target = document.elementFromPoint(origin.x, origin.y) ?? from;
    target.dispatchEvent(pointer("pointerdown", origin, 1));
    document.dispatchEvent(pointer("pointermove", { x: origin.x + 12, y: origin.y + 4 }, 1));
    document.dispatchEvent(pointer("pointermove", end, 1));
  });
  return act(() => void document.dispatchEvent(pointer("pointerup", end, 0)));
}

it("opens a thread beside the open one from its menu, and both keep their face", async () => {
  await using _app = await openAt("one", quiet("one", "two", "three"));
  expect(paneHeaders()).toHaveLength(0);

  await userEvent.click(rowOf("two"), { button: "right" });
  const open = page.getByRole("menuitem", { name: "Open in split view" });
  expect(open.element().querySelector("svg")).not.toBeNull();
  await userEvent.click(open);
  await showsLayout("0012 one", "0112 two");

  await expect.element(inPane("one").getByText("one: question 0")).toBeVisible();
  await expect.element(inPane("two").getByText("two: question 0")).toBeVisible();
  for (const name of ["one", "two"]) {
    const face = rowOf(name).querySelector("[data-mood]")!.innerHTML;
    expect(paneOf(name).querySelector("[data-split-pane-header] [data-mood]")?.innerHTML).toBe(
      face,
    );
    expect(get(`[data-split-row="${keyOf(name)}"] [data-mood]`).innerHTML).toBe(face);
  }
  // A thread that is in the split has nothing to open.
  await userEvent.click(rowOf("two"), { button: "right" });
  await expect.element(page.getByRole("menuitem", { name: /^Rename/ })).toBeVisible();
  await expect
    .element(page.getByRole("menuitem", { name: "Open in split view" }))
    .not.toBeInTheDocument();
  await userEvent.keyboard("{Escape}");

  await inPane("two").getByRole("button", { name: "Close" }).click();
  await vi.waitFor(() => expect(paneHeaders()).toHaveLength(0));
  await expect.element(group).not.toBeInTheDocument();
});

it("answers an agent in a pane without leaving the active one", async () => {
  await using _app = await openAt("one", [threadWithHistory("one", 1), approval("two", 3)]);
  await act(() => splitWith(refOf("one"), refOf("two")));
  await showsLayout("0012 one", "0112 two");
  expect(paneOf("two").querySelector("[data-split-pane-header] [data-mood]")).toHaveAttribute(
    "data-mood",
    "asks",
  );

  await inPane("two")
    .getByRole("button", { name: /^Approve/ })
    .first()
    .click();
  await vi.waitFor(() =>
    expect(
      dispatchedCommands().filter((command) => command.type === "runtime-request.respond"),
    ).toHaveLength(1),
  );
  expect(activePane()).toBe("one");
});

it("fills four panes by dragging, and swaps two by a header", async () => {
  await using _app = await openAt("one", quiet("one", "two", "three", "four"));
  await drag(rowOf("two"), "one", 0.95, 0.5);
  await showsLayout("0012 one", "0112 two");
  await drag(rowOf("three"), "two", 0.5, 0.75);
  await showsLayout("0012 one", "0111 two", "1111 three");
  await drag(rowOf("four"), "one", 0.5, 0.75);
  await showsLayout("0011 one", "0111 two", "1011 four", "1111 three");

  await drag(paneOf("three").querySelector("[data-split-pane-header]")!, "one", 0.5, 0.5);
  await showsLayout("0011 three", "0111 two", "1011 four", "1111 one");
  expect(activePane()).toBe("one");
});

it("moves between panes, zooms and closes from the keyboard", async () => {
  await using _app = await openAt("one", quiet("one", "two"));
  await act(() => splitWith(refOf("one"), refOf("two")));
  await vi.waitFor(() => expect(messageBoxIn("two")).not.toBeNull());

  await userEvent.click(messageBoxIn("one")!);
  await userEvent.keyboard("{Control>}{Alt>}{ArrowRight}{/Alt}{/Control}");
  await vi.waitFor(() => expect(activePane()).toBe("two"));
  await vi.waitFor(() => expect(messageBoxIn("two")!.contains(document.activeElement)).toBe(true));

  await userEvent.keyboard("{Control>}{Alt>}z{/Alt}{/Control}");
  await showsLayout("0022 two");
  await expect.element(page.getByRole("button", { name: "Back to split view" })).toBeVisible();
  await userEvent.keyboard("{Control>}{Alt>}z{/Alt}{/Control}");
  await showsLayout("0012 one", "0112 two");

  await userEvent.keyboard("{Control>}\\{/Control}");
  await vi.waitFor(() => expect(activePane()).toBe("one"));
  expect(paneHeaders()).toHaveLength(0);
});

it("keeps Home whole, with the way back to the split in the sidebar", async () => {
  await using app = await openAt("one", [...quiet("one", "two"), busy("three")]);
  await act(() => splitWith(refOf("one"), refOf("two")));
  await showsLayout("0012 one", "0112 two");

  await userEvent.click(page.getByRole("button", { name: /^Home/ }));
  await vi.waitFor(() => expect(app.router.state.location.pathname).toMatch(/^\/draft\//));
  await vi.waitFor(() => get("[data-home]"));
  expect(paneHeaders()).toHaveLength(0);
  await expect.element(group.getByText("Thread two")).toBeVisible();
  // Home is not a thread, so nothing can be put beside it.
  await userEvent.click(rowOf("three"), { button: "right" });
  await expect.element(page.getByRole("menuitem", { name: /^Rename/ })).toBeVisible();
  await expect
    .element(page.getByRole("menuitem", { name: "Open in split view" }))
    .not.toBeInTheDocument();
  await userEvent.keyboard("{Escape}");

  await userEvent.click(get(`[data-split-row="${keyOf("two")}"] button`));
  await showsLayout("0012 one", "0112 two");
  expect(activePane()).toBe("two");
});

it("gives a new thread its own pane, and Home takes that empty draft back", async () => {
  await using _app = await openAt("one", quiet("one", "two"));
  await userEvent.click(page.getByRole("button", { name: "Split view" }));
  await userEvent.click(page.getByRole("button", { name: "New thread here" }));
  await vi.waitFor(() => expect(paneHeaders()).toHaveLength(2));
  // The plain page of a new thread, not Home.
  expect(find("[data-home]")).toBeNull();
  await expect.element(group.getByText("New thread").last()).toBeVisible();

  await userEvent.click(page.getByRole("button", { name: /^Home/ }));
  await vi.waitFor(() => get("[data-home]"));
  expect(paneHeaders()).toHaveLength(0);
  await expect.element(group).not.toBeInTheDocument();
});

it("shows only the active pane in a narrow window, and the others once there is room", async () => {
  await using _app = await openAt("one", quiet("one", "two"));
  await act(() => splitWith(refOf("one"), refOf("two")));
  await showsLayout("0012 one", "0112 two");
  await page.viewport(820, 500);
  await showsLayout("0022 one");
  await page.viewport(1360, 900);
  await showsLayout("0012 one", "0112 two");
});

it("opens a group's threads together, the first four of more", async () => {
  const group = { id: "menu", name: "Site menu" };
  const threads = quiet("one", "two", "three", "four", "five").map((thread) => ({
    ...thread,
    shell: { group },
  }));
  await using _app = await openAt(null, threads, { settings: { threadGroupsEnabled: true } });
  await userEvent.click(page.getByRole("button", { name: "Group actions for Site menu" }));
  await userEvent.click(page.getByRole("menuitem", { name: "Open in split view 4 of 5" }));

  await vi.waitFor(() => expect(paneHeaders()).toHaveLength(4));
  const listed = [
    ...document.querySelectorAll<HTMLElement>(`[data-sidebar-row^="${ENVIRONMENT_ID}:"]`),
  ]
    .slice(0, 4)
    .map((row) => row.dataset.sidebarRow?.split(":").at(-1));
  await showsLayout(
    ...["0011", "0111", "1011", "1111"].map((place, index) => `${place} ${listed[index]}`),
  );
  expect(activePane()).toBe(listed[0]);
});

async function chooseInMenu(name: string, item: string) {
  await userEvent.click(rowOf(name), { button: "right" });
  await userEvent.click(page.getByRole("menuitem", { name: new RegExp(`^${item}`) }));
}
/** Opens the plain page of a new thread in a pane beside the open one. */
async function startNewThread() {
  await userEvent.click(page.getByRole("button", { name: "Split view" }));
  await userEvent.click(page.getByRole("button", { name: "New thread here" }));
  await expect.element(group.getByText("New thread").last()).toBeVisible();
}

const activeMessageBox = () => messageBoxIn(activePane()!)!;
async function chooseProject(name: string) {
  await userEvent.click(page.getByRole("combobox", { name: "render" }));
  await userEvent.click(page.getByRole("option", { name }));
  await expect.element(page.getByRole("combobox", { name })).toBeVisible();
}
/** Opens a new thread that is ready to send in a pane beside thread "one". */
async function openDraftPane(name: string) {
  await act(() => {
    useComposerDraftStore
      .getState()
      .setProjectDraftThreadId(
        scopeProjectRef(ENVIRONMENT_ID, PROJECT_ID),
        DraftId.make(`draft-${name}`),
        { threadId: ThreadId.make(name), envMode: "local", workspaceExplicit: true },
      );
    splitWith(refOf("one"), refOf(name));
  });
  await userEvent.click(page.getByRole("button", { name: "Click to write this thread" }));
  await vi.waitFor(() => expect(activePane()).toBe(name));
}

it("closes the pane of an archived thread and goes on with the one beside it", async () => {
  await using _app = await openAt("one", quiet("one", "two", "three"));
  await act(() => splitWith(refOf("one"), refOf("two")));
  await act(() => splitWith(refOf("one"), refOf("three")));
  await showsLayout("0012 one", "0111 two", "1111 three");

  await chooseInMenu("one", "Archive");
  await showsLayout("0021 two", "1021 three");
  expect(activePane()).toBe("two");
  await expect.element(page.getByText("Thread unavailable")).not.toBeInTheDocument();

  await chooseInMenu("three", "Archive");
  await showsLayout("0022 two");
  expect(paneHeaders()).toHaveLength(0);
});

it("gives an archived thread its pane back on undo", async () => {
  await using _app = await openAt("one", quiet("one", "two"));
  await act(() => splitWith(refOf("one"), refOf("two")));
  await showsLayout("0012 one", "0112 two");
  await chooseInMenu("two", "Archive");
  await showsLayout("0022 one");
  await userEvent.click(page.getByRole("button", { name: /undo/i }));
  await showsLayout("0012 one", "0112 two");
});

it("closes the pane of a deleted thread", async () => {
  // Deleting first stops the agent, which reads its sessions.
  using _sessions = answerRpc(ORCHESTRATION_V2_WS_METHODS.getThreadProjection, () =>
    Effect.die("No session"),
  );
  await using _app = await openAt("one", quiet("one", "two", "three"));
  await act(() => splitWith(refOf("one"), refOf("two")));
  await act(() => splitWith(refOf("one"), refOf("three")));
  await showsLayout("0012 one", "0111 two", "1111 three");
  await chooseInMenu("two", "Delete");
  await showsLayout("0012 one", "0112 three");
  await chooseInMenu("one", "Delete");
  await showsLayout("0022 three");
});

it("goes on with the next pane when the active thread is gone from the server", async () => {
  await using _app = await openAt("one", quiet("one", "two", "three"));
  await act(() => splitWith(refOf("one"), refOf("two")));
  await showsLayout("0012 one", "0112 two");
  await act(() =>
    updateFakeThreads([
      { ...threadWithHistory("one", 1), deleted: true },
      ...quiet("two", "three"),
    ]),
  );
  await showsLayout("0022 two");
});

it("stays in the split when settling moves on to the next thread", async () => {
  await using _app = await openAt("one", quiet("one", "two", "three"));
  const [first, next, last] = [
    ...document.querySelectorAll<HTMLElement>(`[data-sidebar-row^="${ENVIRONMENT_ID}:"]`),
  ].map((row) => row.dataset.sidebarRow!.split(":").at(-1)!);
  await userEvent.click(rowOf(first!));
  await vi.waitFor(() => expect(activePane()).toBe(first));
  await act(() => splitWith(refOf(first!), refOf(last!)));
  await showsLayout(`0012 ${first}`, `0112 ${last}`);
  await chooseInMenu(first!, "Settle");
  await showsLayout(`0012 ${next}`, `0112 ${last}`);
  expect(activePane()).toBe(next);
});

it("closes the pane of a discarded draft, and undo brings both back", async () => {
  await using _app = await openAt("one", quiet("one", "two"));
  const draftId = DraftId.make("draft-discarded");
  await act(() => {
    const drafts = useComposerDraftStore.getState();
    drafts.setProjectDraftThreadId(scopeProjectRef(ENVIRONMENT_ID, PROJECT_ID), draftId, {
      threadId: ThreadId.make("unsent"),
    });
    drafts.setPrompt(draftId, "Fix the footer");
    splitWith(refOf("one"), refOf("unsent"));
  });
  await showsLayout("0012 one", "0112 unsent");
  await act(() => discardComposerDraft(draftId));
  await showsLayout("0022 one");
  await userEvent.click(page.getByRole("button", { name: /undo/i }));
  await showsLayout("0012 one", "0112 unsent");
  await expect.element(inPane("unsent").getByText("Fix the footer")).toBeVisible();
  expect(readPaneAfterDraft(draftId)).toBeUndefined();
});

it("goes on with the next pane when the draft on screen is discarded", async () => {
  await using _app = await openAt("one", quiet("one", "two"));
  await act(() => splitWith(refOf("one"), refOf("two")));
  await startNewThread();
  await userEvent.click(activeMessageBox());
  await userEvent.keyboard("Fix the footer");
  await expect.element(page.getByText("Fix the footer").first()).toBeVisible();
  const draftId = useComposerDraftStore.getState().getDraftIdByRef(refOf(activePane()!));
  await act(() => discardComposerDraft(draftId!));
  await showsLayout("0012 one", "0112 two");
  expect(find("[data-home]")).toBeNull();
});

it("gives back both panes when two archives are undone together", async () => {
  await using _app = await openAt("one", quiet("one", "two", "three"));
  await act(() => splitWith(refOf("one"), refOf("two")));
  await act(() => splitWith(refOf("one"), refOf("three")));
  await showsLayout("0012 one", "0111 two", "1111 three");
  await chooseInMenu("two", "Archive");
  await showsLayout("0012 one", "0112 three");
  await chooseInMenu("one", "Archive");
  await showsLayout("0022 three");
  await userEvent.click(page.getByRole("button", { name: /undo/i }));
  await showsLayout("0012 one", "0111 two", "1111 three");
});

it("keeps the pane of a thread that is still being sent when another one starts", async () => {
  using _launch = answerRpc(ORCHESTRATION_V2_WS_METHODS.launchThread, () => Effect.never);
  await using _app = await openAt("one", quiet("one", "two"));
  await openDraftPane("sending");
  await userEvent.click(messageBoxIn("sending")!);
  await userEvent.keyboard("Hello there{Enter}");
  await vi.waitFor(() => expect(messageBoxIn("sending")?.textContent).toBe(""));
  await userEvent.keyboard("{Control>}{Shift>}o{/Shift}{/Control}");
  await vi.waitFor(() => expect(paneHeaders()).toHaveLength(3));
  expect(paneOf("sending")).toBeVisible();
});

it("keeps the split when a thread that is still being sent is clicked", async () => {
  using _launch = answerRpc(ORCHESTRATION_V2_WS_METHODS.launchThread, () => Effect.never);
  await using _app = await openAt("one", quiet("one", "two"));
  await openDraftPane("leaving");
  await userEvent.click(messageBoxIn("leaving")!);
  await userEvent.keyboard("Hello there{Enter}");
  await vi.waitFor(() => expect(messageBoxIn("leaving")?.textContent).toBe(""));
  await userEvent.click(get(`[data-split-row="${keyOf("one")}"] button`));
  await vi.waitFor(() => expect(activePane()).toBe("one"));

  await userEvent.click(inPane("leaving").getByText("Sending your message…"));
  await showsLayout("0012 one", "0112 leaving");
  expect(activePane()).toBe("one");
  // From the sidebar it still opens in its place, where the sent draft waits for its thread.
  await userEvent.click(get(`[data-split-row="${keyOf("leaving")}"] button`));
  await vi.waitFor(() => expect(activePane()).toBe("leaving"));
  await showsLayout("0012 one", "0112 leaving");
});

it("puts the new thread in the active pane after a message is sent in the background", async () => {
  using _launch = answerRpc(ORCHESTRATION_V2_WS_METHODS.launchThread, () => Effect.never);
  await using _app = await openAt("one", quiet("one", "two"));
  await openDraftPane("sent");
  await userEvent.click(messageBoxIn("sent")!);
  await userEvent.keyboard("Hello there{Control>}{Enter}{/Control}");
  await vi.waitFor(() => expect(["one", "sent"]).not.toContain(activePane()));
  expect(paneHeaders()).toHaveLength(2);
  expect(paneOf("one")).toBeVisible();
});

it("closes the empty pane of a project when another new thread moves to it", async () => {
  await using _app = await openAt("one", quiet("one", "two"), {
    extraProjects: [{ id: ProjectId.make("project-docs"), title: "docs" }],
  });
  await startNewThread();
  await chooseProject("docs");
  await userEvent.click(get(`[data-split-row="${keyOf("one")}"] button`));
  await vi.waitFor(() => expect(activePane()).toBe("one"));
  await startNewThread();
  await vi.waitFor(() => expect(paneHeaders()).toHaveLength(3));
  await userEvent.click(activeMessageBox());
  await userEvent.keyboard("Fix the footer");
  await chooseProject("docs");
  await vi.waitFor(() => expect(paneHeaders()).toHaveLength(2));
  await expect.element(page.getByText("Thread unavailable")).not.toBeInTheDocument();
});

it("keeps one pane for an empty new thread when its project changes", async () => {
  await using _app = await openAt("one", quiet("one", "two"), {
    extraProjects: [{ id: ProjectId.make("project-docs"), title: "docs" }],
  });
  await act(() => splitWith(refOf("one"), refOf("two")));
  await startNewThread();
  await vi.waitFor(() => expect(paneHeaders()).toHaveLength(3));

  await chooseProject("docs");
  expect(paneHeaders()).toHaveLength(3);
  expect(group.getByText("New thread").elements()).toHaveLength(1);
});

it("keeps the pane of a new thread whose first message fails after another pane is opened", async () => {
  const reply = Deferred.makeUnsafe<never, OrchestrationV2ThreadLaunchError>();
  let sent: OrchestrationV2ThreadLaunchInput | undefined;
  using _launch = answerRpc(
    ORCHESTRATION_V2_WS_METHODS.launchThread,
    (input: OrchestrationV2ThreadLaunchInput) => {
      sent = input;
      return Deferred.await(reply);
    },
  );
  await using _app = await openAt("one", quiet("one", "two"));
  await openDraftPane("refused");
  await userEvent.click(messageBoxIn("refused")!);
  await userEvent.keyboard("Hello there{Enter}");
  await vi.waitFor(() => expect(sent).toBeDefined());
  await userEvent.click(get(`[data-split-row="${keyOf("one")}"] button`));
  await vi.waitFor(() => expect(activePane()).toBe("one"));

  await act(
    () =>
      void Deferred.doneUnsafe(
        reply,
        Effect.fail(
          new OrchestrationV2ThreadLaunchError({
            commandId: sent!.commandId,
            projectId: sent!.projectId,
            message: "Taken",
            threadIdTaken: true,
          }),
        ),
      ),
  );
  await expect.element(page.getByRole("button", { name: /Hello there/ }).last()).toBeVisible();
  await expect.element(page.getByText("Thread unavailable")).not.toBeInTheDocument();
  expect(paneHeaders()).toHaveLength(2);
});

it("leaves Ctrl+\\ to a terminal and to an open popover", async () => {
  await using _app = await openAt("one", quiet("one", "two"));
  await act(() => splitWith(refOf("one"), refOf("two")));
  await showsLayout("0012 one", "0112 two");
  const terminal = document.createElement("div");
  terminal.dataset.terminalOwner = "drawer";
  const input = terminal.appendChild(document.createElement("textarea"));
  paneOf("one").append(terminal);
  let reached = 0;
  input.addEventListener("keydown", (event) => {
    if (event.code === "Backslash") reached += 1;
  });
  input.focus();
  await userEvent.keyboard("{Control>}\\{/Control}");
  expect(reached).toBe(1);
  terminal.remove();

  await userEvent.click(page.getByRole("button", { name: "Split view" }));
  await expect.element(page.getByRole("button", { name: "Exit split view" })).toBeVisible();
  await userEvent.keyboard("{Control>}\\{/Control}");
  await userEvent.keyboard("{Escape}");
  await showsLayout("0012 one", "0112 two");
});

it("puts the caret where the message box of another pane was clicked", async () => {
  await using _app = await openAt("one", quiet("one", "two"));
  await act(() => splitWith(refOf("one"), refOf("two")));
  await expect.element(inPane("two").getByText("two: question 0")).toBeVisible();
  await vi.waitFor(() => expect(messageBoxIn("two")).not.toBeNull());
  await userEvent.click(messageBoxIn("two")!);
  await vi.waitFor(() => expect(activePane()).toBe("two"));
  await userEvent.keyboard("hello world");
  await vi.waitFor(() => expect(messageBoxIn("two")!.textContent).toBe("hello world"));
  await userEvent.click(messageBoxIn("one")!);
  await vi.waitFor(() => expect(activePane()).toBe("one"));

  await vi.waitFor(() => expect(messageBoxIn("two")!.textContent).toBe("hello world"));
  const text = document.createRange();
  text.selectNodeContents(messageBoxIn("two")!);
  const words = text.getBoundingClientRect();
  const box = messageBoxIn("two")!.getBoundingClientRect();
  await userEvent.click(messageBoxIn("two")!, {
    position: { x: words.left - box.left + 1, y: words.top - box.top + words.height / 2 },
  });
  await vi.waitFor(() => expect(activePane()).toBe("two"));
  await vi.waitFor(() => expect(messageBoxIn("two")!.contains(document.activeElement)).toBe(true));
  await userEvent.keyboard("B");
  await vi.waitFor(() => expect(messageBoxIn("two")!.textContent).toBe("Bhello world"));
});

it("gives every pane a one-line message box with its own settings below", async () => {
  await using _app = await openAt("one", quiet("one", "two"), { providers: [CODEX_PROVIDER] });
  await act(() => splitWith(refOf("one"), refOf("two")));
  for (const name of ["one", "two"]) {
    const row = () => paneOf(name).querySelector('[data-slot="composer-context-strip"]');
    await vi.waitFor(() => expect(row()?.textContent).toContain("GPT-5.4"));
    const box = paneOf(name).querySelector('[data-chat-composer-main-surface="true"]')!;
    await vi.waitFor(() => expect(box.getBoundingClientRect().height).toBeLessThan(56));
  }
  // The placeholder does not wrap in a narrow pane.
  await page.viewport(1100, 900);
  await vi.waitFor(() => expect(paneOf("two").getBoundingClientRect().width).toBeLessThan(430));
  for (const name of ["one", "two"]) {
    const box = paneOf(name).querySelector('[data-chat-composer-main-surface="true"]')!;
    await vi.waitFor(() => expect(box.getBoundingClientRect().height).toBeLessThan(56));
  }
  // The picker of a pane that is not active opens on the first click.
  await userEvent.click(inPane("two").getByRole("button", { name: /^Permissions/ }));
  await expect.element(page.getByRole("menu").or(page.getByRole("listbox")).first()).toBeVisible();
});
