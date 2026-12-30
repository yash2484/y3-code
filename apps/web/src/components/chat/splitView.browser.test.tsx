import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import type * as Context from "effect/Context";
import { page, userEvent } from "vite-plus/test/browser";
import { expect, it, vi } from "vite-plus/test";

import "~/index.css";
import "~/components/ChatView";
import { __setClientSettingsForTests, getClientSettings } from "~/hooks/useSettings";
import { EVEN_SPLIT_LINES } from "~/threadSplit";
import { exitSplit, setSplitLines, splitWith } from "~/threadSplitStore";
import { approval, busy } from "../../../test/fakeAgents";
import {
  dispatchedCommands,
  ENVIRONMENT_ID,
  type FakeDriver,
  type FakeThread,
  installFakeEnvironment,
  threadWithHistory,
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
  settings?: Record<string, unknown>,
) {
  await page.viewport(1360, 900);
  const environment = installFakeEnvironment([...threads], {
    acceptCommands: true,
    ...(settings ? { settings } : {}),
  });
  const app = await openApp(name === null ? "/" : `/${ENVIRONMENT_ID}/${name}`, () =>
    __setClientSettingsForTests({ ...getClientSettings(), sidebarWorkingShelfEnabled: false }),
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
  await expect.element(group.getByText("New thread")).toBeVisible();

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
  await using _app = await openAt(null, threads, { threadGroupsEnabled: true });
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
