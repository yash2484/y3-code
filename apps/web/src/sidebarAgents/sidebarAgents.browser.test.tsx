import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { RuntimeRequestId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import type {
  OrchestrationV2RuntimeRequest,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import type * as Context from "effect/Context";
import { page, userEvent } from "vite-plus/test/browser";
import { expect, it, vi } from "vite-plus/test";

import "~/index.css";
import "~/components/ChatView";
import { __setClientSettingsForTests, getClientSettings } from "~/hooks/useSettings";
import { useThreadSelectionStore } from "~/threadSelectionStore";
import {
  approval,
  busy,
  finished,
  question,
  readOnlyAccess,
  tool,
  unread,
} from "../../test/fakeAgents";
import {
  dispatchedCommands,
  dropConnection,
  ENVIRONMENT_ID,
  type FakeDriver,
  type FakeThread,
  installFakeEnvironment,
  isThreadLoaded,
  rejectPendingCommand,
  setFakeCheckouts,
  threadWithHistory,
  updateFakeThreads,
} from "../../test/fakeEnvironment";
import { openApp } from "../../test/openApp";
import { fakeTimers } from "../../test/render";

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

const PROJECT_ICON = ".size-4";
const FACES = "t3code:thread-faces:v1";
function setup(faces?: "all" | "active" | "none"): Disposable {
  localStorage.removeItem(FACES);
  if (faces) localStorage.setItem(FACES, JSON.stringify(faces));
  return { [Symbol.dispose]: () => localStorage.removeItem(FACES) };
}

const rowOf = (name: string) =>
  page.elementLocator(
    document.querySelector<HTMLElement>(
      `[data-sidebar-row="${scopedThreadKey(scopeThreadRef(ENVIRONMENT_ID, name as never))}"]`,
    )!,
  );
const faceOf = (name: string) => rowOf(name).element().querySelector<SVGElement>("[data-mood]");
const cardElement = () => document.querySelector<HTMLElement>("[data-thread-hover-card]");
const card = page.getByTestId("thread-hover-card");
const inCard = {
  text: (text: string | RegExp) => card.getByText(text),
  // The card is described by its row, so it is hidden from assistive technology.
  button: (name: string | RegExp) =>
    card.getByRole("button", {
      name,
      includeHidden: true,
      ...(typeof name === "string" ? { exact: true } : {}),
    }),
};
const answers = () =>
  dispatchedCommands().filter((command) => command.type === "runtime-request.respond");

/** Working threads are listed with the others here. By default a closed section holds them. */
async function openSidebar(
  settings: Partial<ReturnType<typeof getClientSettings>> = {},
  path = "/",
) {
  await page.viewport(1280, 860);
  return openApp(path, () =>
    __setClientSettingsForTests({
      ...getClientSettings(),
      sidebarWorkingShelfEnabled: false,
      ...settings,
    }),
  );
}
async function openCard(name: string) {
  await vi.waitFor(() => rowOf(name));
  await rowOf(name).hover();
  await vi.waitFor(() => expect(cardElement()?.textContent).toContain(`Thread ${name}`));
}

/** The same agent, stopped at another command. */
function asksInstead(thread: FakeThread, command: string): FakeThread {
  const id = RuntimeRequestId.make(`${thread.id}-second`);
  const request = thread.shell!.pendingRuntimeRequest!;
  return {
    ...thread,
    shell: { ...thread.shell, pendingRuntimeRequest: { ...request, id } },
    items: [
      ...thread.items.slice(0, -1),
      {
        ...thread.items.at(-1)!,
        id: TurnItemId.make(`${thread.id}-second`),
        requestId: id,
        prompt: command,
      } as unknown as OrchestrationV2TurnItem,
    ],
    runtimeRequests: [
      { ...thread.runtimeRequests![0]!, id } as unknown as OrchestrationV2RuntimeRequest,
    ],
  };
}

const working = (name: string): FakeThread => {
  const agent = busy(name, "The new menu works on phones.");
  return {
    ...agent,
    items: [
      ...agent.items,
      ...["Menu.tsx", "menu.css"].map((path) =>
        tool(agent, path, "file_change", { fileName: path }),
      ),
      tool(agent, "tests", "command_execution", {
        status: "running",
        completedAt: null,
        input: "vp test menu",
        description: "Test the menu",
      }),
    ],
    subagents: ["One", "Two", "Three", "Four", "Five"].map((id) => ({
      ...agent.subagents![0]!,
      id,
      title: `Subagent: ${id}`,
      progress: `${id} progress`,
    })) as unknown as NonNullable<FakeThread["subagents"]>,
  };
};

const buttonTop = (name: string) => inCard.button(name).element().getBoundingClientRect().top;

it.each([
  { faces: undefined, moods: ["working", "asks", "done", "idle"] },
  { faces: "active", moods: ["working", "asks", undefined, undefined] },
  { faces: "none", moods: [undefined, undefined, undefined, undefined] },
] as const)("shows faces on cards by the setting: $faces", async ({ faces, moods }) => {
  using _faces = setup(faces);
  using _environment = installFakeEnvironment([
    busy("camera", "The lens works."),
    approval("login", 3),
    finished(busy("report", "Writing."), "It is ready."),
    threadWithHistory("docs", 1),
  ]);
  await using _app = await openSidebar();
  const names = ["camera", "login", "report", "docs"];
  await vi.waitFor(() => names.forEach((name) => rowOf(name)));

  expect(names.map((name) => faceOf(name)?.dataset.mood)).toEqual(moods);
  for (const name of names) {
    const row = rowOf(name).element();
    // The icon's color tells projects apart, so a face joins it rather than replacing it.
    expect(row.querySelectorAll(PROJECT_ICON)).toHaveLength(1);
    // Three lines, as without faces.
    expect(row.getBoundingClientRect().height).toBe(78);
  }
});

it.each(["14px", "16px", "19px"])(
  "keeps a face in the top line, over the title, at a font size of %s",
  async (fontSize) => {
    using _faces = setup();
    using _environment = installFakeEnvironment([busy("camera", "The lens works.")]);
    await using _app = await openSidebar();
    await vi.waitFor(() => rowOf("camera"));
    const root = document.documentElement;
    const before = root.style.fontSize;
    using _fontSize = { [Symbol.dispose]: () => (root.style.fontSize = before) };
    root.style.fontSize = fontSize;

    const row = rowOf("camera").element().getBoundingClientRect();
    const face = faceOf("camera")!.getBoundingClientRect();
    const title = rowOf("camera").getByText("Thread camera").element().getBoundingClientRect();
    expect([face.width, face.height]).toEqual([22, 22]);
    expect(face.top).toBeGreaterThan(row.top);
    expect(face.left).toBe(title.left);
    expect(face.bottom).toBeLessThanOrEqual(title.top + 1);
  },
);

it.each([
  {
    row: "a card of one line without the project's name",
    settings: {
      sidebarRowLayout: {
        top: ["projectIcon", "title", "time"],
        middle: [],
        bottom: [],
        hidden: ["projectName", "environment", "agents"],
      },
    },
    icons: 1,
  },
  { row: "a row in its project's folder", settings: { boringSidebarEnabled: true }, icons: 0 },
])("shows a small face on $row", async ({ settings, icons }) => {
  using _faces = setup();
  using _environment = installFakeEnvironment([busy("camera", "The lens works.")]);
  await using _app = await openSidebar(settings);
  await vi.waitFor(() => {
    const row = rowOf("camera").element();
    expect(row.querySelectorAll(PROJECT_ICON)).toHaveLength(icons);
    expect(row.getBoundingClientRect().height).toBe(36);
    expect(faceOf("camera")!.getBoundingClientRect().width).toBe(22);
  });
});

it("approves the thread whose card is open, and stays open to show what comes next", async () => {
  using _faces = setup();
  let isHeld = true;
  const gate = approval("gate", 3);
  const other = approval("other", 9);
  using _environment = installFakeEnvironment([gate, other], {
    acceptCommands: true,
    holdCommand: () => isHeld,
  });
  await using app = await openSidebar({ sidebarWorkingShelfEnabled: true });
  const place = app.router.state.location.pathname;
  const messageBox = page.getByRole("main").getByRole("textbox").first();
  await messageBox.click();
  await openCard("gate");
  await expect.element(inCard.text("git push origin gate")).toBeVisible();

  await inCard.button("Approve").click();
  await expect.element(inCard.button("Approve")).toBeDisabled();
  isHeld = false;
  await rejectPendingCommand("The agent has already stopped.");
  await expect.element(inCard.text("The agent has already stopped.")).toBeVisible();
  await inCard.button("Approve").click();
  await vi.waitFor(() =>
    expect(answers()).toMatchObject([
      { threadId: "gate", requestId: "request-gate", decision: "accept" },
      { threadId: "gate", requestId: "request-gate", decision: "accept" },
    ]),
  );
  expect(app.router.state.location.pathname).toBe(place);
  expect(useThreadSelectionStore.getState().selectedThreadKeys.size).toBe(0);
  await expect.element(messageBox).toHaveFocus();

  updateFakeThreads([busy("gate", "Pushed. Next: the release notes."), other]);
  // Its row goes to the closed Working section, with the pointer still in the card.
  await expect
    .element(page.getByTestId("sidebar-row-card").getByText("Thread gate"))
    .not.toBeInTheDocument();
  await expect.element(inCard.text("Pushed. Next: the release notes.")).toBeVisible();
  await messageBox.hover();
  await vi.waitFor(() => expect(cardElement()).toBeNull());
});

/** Moves faked time on in small steps, which leaves the page room to draw between them. */
const passTime = async (duration: number) => {
  for (let passed = 0; passed < duration; passed += 20) await vi.advanceTimersByTimeAsync(20);
};

it.each([
  { how: "takes the place of another", before: approval("swap", 3), between: [] },
  {
    how: "comes from a new run in a card that stayed open",
    before: approval("swap", 3),
    between: [threadWithHistory("swap", 1)],
  },
  { how: "comes up in an idle thread's card", before: threadWithHistory("swap", 1), between: [] },
])("lets a click on its way pass when a request $how", async ({ before, between }) => {
  using _faces = setup();
  using _environment = installFakeEnvironment([before], { acceptCommands: true });
  await using _app = await openSidebar();
  await openCard("swap");
  for (const thread of between) {
    updateFakeThreads([thread]);
    await expect.element(inCard.button("Approve")).not.toBeInTheDocument();
  }
  using _timers = fakeTimers();
  updateFakeThreads([asksInstead(approval("swap", 3), "rm -rf build")]);
  await passTime(300);
  expect(cardElement()?.textContent).toContain("rm -rf build");
  const { x, y, width, height } = inCard.button("Approve").element().getBoundingClientRect();
  document
    .elementFromPoint(x + width / 2, y + height / 2)
    ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  await passTime(100);
  expect(answers()).toHaveLength(0);

  await passTime(500);
  await inCard.button("Approve").click();
  await vi.waitFor(() =>
    expect(answers()).toMatchObject([{ requestId: "swap-second", decision: "accept" }]),
  );
});

it("offers no answer to a request the window leaves no room to read", async () => {
  using _faces = setup();
  const lines = Array.from({ length: 30 }, (_, index) => `echo step-${index}`).join("\n");
  using _environment = installFakeEnvironment([asksInstead(approval("tight", 3), lines)]);
  using _size = { [Symbol.dispose]: () => (document.documentElement.style.fontSize = "") };
  await using _app = await openSidebar();
  document.documentElement.style.fontSize = "32px";
  await page.viewport(1000, 360);
  await openCard("tight");
  await expect.element(inCard.text(/no room to show this request/)).toBeVisible();
  await expect.element(inCard.button("Approve")).not.toBeInTheDocument();
});

/** Needs faked time: after each drop the app waits longer before it reconnects. */
async function connectionIsBack() {
  const approve = inCard.button("Approve");
  for (let passed = 0; passed < 60_000 && !approve.query()?.matches(":enabled"); passed += 20) {
    await passTime(20);
  }
  expect(approve.element()).toBeEnabled();
}

/**
 * Loses the connection, and checks that the buttons wait again once it is back. Returns
 * whether that took less than their wait.
 */
async function loseConnectionBriefly() {
  using _timers = fakeTimers();
  let isShort = true;
  setTimeout(() => (isShort = false), 500);
  const approve = inCard.button("Approve");
  const isWaiting = () => approve.element().closest("[inert]") !== null;
  {
    using _lost = dropConnection();
    await passTime(40);
    await expect.element(approve).toBeDisabled();
    await expect.element(inCard.text(/You can answer once the connection is back/)).toBeVisible();
  }
  await connectionIsBack();
  const wasShort = isShort;
  expect(isWaiting()).toBe(true);
  await passTime(600);
  expect(isWaiting()).toBe(false);
  return wasShort;
}

it("keeps a request it had room for when its own messages take some of that room", async () => {
  using _faces = setup();
  const lines = Array.from({ length: 30 }, (_, index) => `echo step-${index}`).join("\n");
  using _environment = installFakeEnvironment([asksInstead(approval("snug", 3), lines)]);
  using _size = { [Symbol.dispose]: () => (document.documentElement.style.fontSize = "") };
  await using _app = await openSidebar();
  document.documentElement.style.fontSize = "32px";
  await page.viewport(1000, 440);
  await openCard("snug");
  await inCard.button("Approve").click();
  await vi.waitFor(() => expect(answers()).toHaveLength(1));
  await rejectPendingCommand("The agent has already stopped. ".repeat(20));
  const refusal = inCard.text(/^The agent has already stopped/);
  await expect.element(refusal).toBeVisible();
  // A long message scrolls, so that the request keeps its room.
  const lineHeight = Number.parseFloat(getComputedStyle(refusal.element()).lineHeight);
  expect(refusal.element().clientHeight).toBeLessThan(2 * lineHeight);
  await expect.element(inCard.button("Approve")).toBeEnabled();
  // Only the first drop in this file is short: the app waits longer to reconnect after each one.
  expect(await loseConnectionBriefly()).toBe(true);
});

it("keeps every choice of a question in view beside a long error", async () => {
  using _faces = setup();
  using _environment = installFakeEnvironment([question("pick", ["Red", "Green", "Blue", "Gold"])]);
  await using _app = await openSidebar();
  await openCard("pick");
  await inCard.button(/^Red/).click();
  await vi.waitFor(() => expect(answers()).toHaveLength(1));
  await rejectPendingCommand("The agent has already stopped. ".repeat(60));
  await expect.element(inCard.text(/^The agent has already stopped/)).toBeVisible();
  const choices = inCard.button(/^Gold/).element().closest("ul")!;
  expect(choices.scrollHeight).toBeLessThanOrEqual(choices.clientHeight);
});

it("turns the answers off while the connection is lost, and says why", async () => {
  using _faces = setup();
  using _environment = installFakeEnvironment([approval("link", 3), threadWithHistory("docs", 1)], {
    acceptCommands: true,
  });
  // Home loads the threads it lists, so this is another page. No other test may load this one,
  // because the app keeps what it has loaded.
  await using _app = await openSidebar({}, `/${ENVIRONMENT_ID}/docs`);
  await vi.waitFor(() => rowOf("link"));
  {
    using _timers = fakeTimers();
    {
      using _lost = dropConnection();
      await openCard("link");
      await expect.element(inCard.text(/^Not connected, so this may be out of date/)).toBeVisible();
    }
    await connectionIsBack();
  }
  await loseConnectionBriefly();
  await inCard.button("Approve").click();
  await vi.waitFor(() => expect(answers()).toMatchObject([{ decision: "accept" }]));
});

it("gives the focus back when the menu of other decisions is dismissed", async () => {
  using _faces = setup();
  using _environment = installFakeEnvironment([approval("menu", 3)], { acceptCommands: true });
  await using _app = await openSidebar();
  const messageBox = page.getByRole("main").getByRole("textbox").first();
  await messageBox.click();
  await openCard("menu");
  await inCard.button("More approval options").click();
  await expect
    .element(page.getByRole("menuitem", { name: "Cancel", includeHidden: true }).first())
    .toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(messageBox).toHaveFocus();
  expect(cardElement()).not.toBeNull();
});

it("keeps the buttons in the window and in place while the card changes around them", async () => {
  using _faces = setup();
  const lines = Array.from({ length: 60 }, (_, index) => `echo step-${index}`).join("\n");
  const long = asksInstead(approval("long", 3), lines);
  using _environment = installFakeEnvironment([long], { acceptCommands: true });
  await using _app = await openSidebar();
  await page.viewport(1000, 300);
  await openCard("long");
  await expect.element(inCard.button("Decline")).toBeInViewport({ ratio: 1 });
  const request = cardElement()!.querySelector("[data-agent-request]")!;
  expect(request.clientHeight).toBeGreaterThanOrEqual(
    4 * Number.parseFloat(getComputedStyle(request).lineHeight) - 1,
  );
  expect(request.textContent).toContain("step-59");
  await inCard.button("Decline").hover();
  await vi.waitFor(() => expect(cardElement()!.style.height).not.toBe(""));
  const top = buttonTop("Decline");

  const agent = working("long");
  updateFakeThreads([
    { ...long, items: [...agent.items, long.items.at(-1)!], subagents: agent.subagents! },
  ]);
  await expect.element(inCard.text("Five progress")).not.toBeInTheDocument();
  await expect.element(inCard.text("2 more")).toBeInTheDocument();
  expect(buttonTop("Decline")).toBeCloseTo(top, 0);
  await inCard.button("Decline").click();
  await vi.waitFor(() => expect(answers()).toMatchObject([{ decision: "decline" }]));
});

it("offers the other decisions in a menu that belongs to the card", async () => {
  using _faces = setup();
  using _environment = installFakeEnvironment([approval("menu", 3)], { acceptCommands: true });
  await using app = await openSidebar();
  const place = app.router.state.location.pathname;
  const messageBox = page.getByRole("main").getByRole("textbox").first();
  await messageBox.click();
  await openCard("menu");
  await inCard.button("More approval options").click();
  await page
    .getByRole("menuitem", { name: "Always allow this session", includeHidden: true })
    .click();
  await vi.waitFor(() =>
    expect(answers()).toMatchObject([{ threadId: "menu", decision: "acceptForSession" }]),
  );
  expect(cardElement()).not.toBeNull();
  expect(app.router.state.location.pathname).toBe(place);
  await messageBox.hover();
  await vi.waitFor(() => expect(cardElement()).toBeNull());
  await expect.element(messageBox).toHaveFocus();
});

it("takes the answer to one question, and leads to the chat for more", async () => {
  using _faces = setup();
  using _environment = installFakeEnvironment(
    [
      question("paint", ["Blue", "Green"]),
      question("many", ["Blue", "Green"], { multiSelect: true }),
    ],
    { acceptCommands: true },
  );
  await using _app = await openSidebar();
  await openCard("paint");
  await inCard.button(/^Green/).click();
  await vi.waitFor(() =>
    expect(answers()).toMatchObject([{ threadId: "paint", answers: { color: "Green" } }]),
  );
  await openCard("many");
  await expect.element(inCard.text(/Open the chat to answer/)).toBeVisible();
  await expect.element(inCard.button(/^Green/)).not.toBeInTheDocument();
});

it("shows what a working agent does, and leaves an idle thread's card as it was", async () => {
  using _faces = setup();
  using _environment = installFakeEnvironment([working("menu"), threadWithHistory("docs", 1)]);
  // Home loads the threads it lists, so this is another page.
  await using _app = await openSidebar({}, `/${ENVIRONMENT_ID}/docs`);
  await vi.waitFor(() => rowOf("menu"));
  expect(isThreadLoaded("menu")).toBe(false);
  await openCard("menu");
  await expect.element(inCard.text("The new menu works on phones.")).toBeVisible();
  await expect.element(inCard.text("Running · Test the menu")).toBeVisible();
  await expect.element(inCard.text("2 files changed")).toBeVisible();
  await expect.element(inCard.text("Three progress")).toBeVisible();
  await expect.element(inCard.text("2 more")).toBeVisible();
  expect(cardElement()!.querySelectorAll("[data-mood]")).toHaveLength(3);

  await openCard("docs");
  // A row keeps its thread loaded for a second after the pointer leaves it.
  await vi.waitFor(() => expect(isThreadLoaded("menu")).toBe(false), { timeout: 5000 });
  expect(cardElement()!.innerText.split("\n").filter(Boolean)).toEqual([
    "Thread docs",
    "RR",
    "render",
    "Render scenarios",
    "main",
    "GPT-5.4",
  ]);
});

it("shows a request it may not answer on a connection that may only read", async () => {
  using _faces = setup();
  using _environment = installFakeEnvironment([approval("vault", 3)]);
  await using _app = await openSidebar();
  await using _access = await readOnlyAccess();
  await openCard("vault");
  await expect.element(inCard.text("git push origin vault")).toBeVisible();
  await expect.element(inCard.text("This connection cannot change threads.")).toBeVisible();
  await expect.element(inCard.button("Approve")).toBeDisabled();
});

it("shows the card of a row reached by keyboard, and lets the focus go on", async () => {
  using _faces = setup();
  using _environment = installFakeEnvironment([approval("first", 3), approval("second", 9)]);
  await using _app = await openSidebar();
  await vi.waitFor(() => rowOf("first"));
  const focusedRow = () =>
    document.activeElement?.closest<HTMLElement>("[data-sidebar-row]")?.dataset.sidebarRow;
  const tabUntil = async (isThere: () => boolean) => {
    for (let press = 0; press < 40 && !isThere(); press += 1) await userEvent.keyboard("{Tab}");
    expect(isThere()).toBe(true);
  };
  await tabUntil(() => focusedRow() !== undefined);
  const row = focusedRow();
  await expect.element(inCard.button("Approve")).toBeVisible();

  await tabUntil(() => focusedRow() !== row);
  expect(cardElement()?.contains(document.activeElement) ?? false).toBe(false);
  await tabUntil(() => focusedRow() === undefined);
  await vi.waitFor(() => expect(cardElement()).toBeNull());
  expect(answers()).toHaveLength(0);
});

const COLORS_OFF = "t3code:sidebar-colors-off:v1";
function withColorsOff(...off: string[]): Disposable {
  localStorage.setItem(COLORS_OFF, JSON.stringify(off));
  return { [Symbol.dispose]: () => localStorage.removeItem(COLORS_OFF) };
}
function withStored(key: string, value: unknown): Disposable {
  localStorage.setItem(key, JSON.stringify(value));
  return { [Symbol.dispose]: () => localStorage.removeItem(key) };
}
function colorOfClass(className: string) {
  const probe = document.body.appendChild(document.createElement("i"));
  probe.className = className;
  const color = colorOf(probe);
  probe.remove();
  return color;
}
const colorOf = (element: Element) => getComputedStyle(element).color;
const backgroundOf = (name: string) => getComputedStyle(rowOf(name).element()).backgroundColor;
const textIn = (name: string, text: string | RegExp) => rowOf(name).getByText(text).element();

const withShell = (thread: FakeThread, shell: FakeThread["shell"]): FakeThread => ({
  ...thread,
  shell: { ...thread.shell, ...shell },
});
const planned = (name: string) =>
  withShell(threadWithHistory(name, 1), {
    interactionMode: "plan",
    hasActionableProposedPlan: true,
  });
const inWorktree = (name: string) =>
  withShell(threadWithHistory(name, 1), { branch: `feat/${name}`, worktreePath: `/work/${name}` });

const colorfulThreads = () => [
  approval("login", 3),
  withShell(busy("menu", "The new menu works on phones."), { runningSubagentCount: 3 }),
  planned("plan"),
  inWorktree("tree"),
  withShell(threadWithHistory("moved", 1), { branch: "feat/moved" }),
  threadWithHistory("docs", 1),
];

const LAYOUTS = [
  { where: "a layout that hides the branch", showsBranch: false, sidebarRowLayout: {} },
  {
    where: "a layout that shows the branch",
    showsBranch: true,
    sidebarRowLayout: { bottom: ["branch:wide", "spacer", "subagents"] },
  },
];

it.each(LAYOUTS)(
  "colors a row for what its thread needs in $where",
  async ({ showsBranch, sidebarRowLayout }) => {
    using _faces = setup();
    using _colors = withColorsOff();
    using _checkouts = setFakeCheckouts({
      "/work/tree": { branch: "feat/tree", insertions: 412, deletions: 96 },
      "/workspace/render": { branch: "main", insertions: 7, deletions: 7 },
    });
    using _environment = installFakeEnvironment(colorfulThreads());
    await using _app = await openSidebar({ sidebarRowLayout });
    await vi.waitFor(() => rowOf("login"));

    const plain = backgroundOf("docs");
    expect(backgroundOf("login")).not.toBe(plain);
    for (const name of ["menu", "plan", "tree", "moved"]) expect(backgroundOf(name)).toBe(plain);

    await expect.element(rowOf("plan").getByText("Plan ready")).toBeVisible();
    // Only the thread with a worktree of its own: the others share a folder, and so its count.
    await expect
      .element(rowOf("tree").getByRole("group", { name: "412 additions, 96 deletions" }))
      .toBeVisible();
    expect(document.querySelectorAll('[data-sidebar-row] [aria-label*="additions"]')).toHaveLength(
      1,
    );

    const amber = colorOfClass("text-warning-foreground");
    await vi.waitFor(() => expect(colorOf(textIn("moved", "feat/moved"))).toBe(amber));
    expect(rowOf("tree").element().textContent?.includes("feat/tree")).toBe(showsBranch);
    expect(rowOf("docs").element().textContent?.includes("main")).toBe(showsBranch);
    if (showsBranch) expect(colorOf(textIn("docs", "main"))).not.toBe(amber);
    const subagents = rowOf("menu").getByRole("img", { name: /subagents? running/ });
    expect(colorOf(subagents.element())).toBe(colorOf(textIn("menu", "Working")));
  },
);

it.each(LAYOUTS)(
  "leaves out each color that is turned off in $where",
  async ({ showsBranch, sidebarRowLayout }) => {
    using _faces = setup();
    using _colors = withColorsOff("needsYou", "plan", "lines", "branch", "subagents");
    using _checkouts = setFakeCheckouts({
      "/work/tree": { branch: "feat/tree", insertions: 412, deletions: 96 },
      "/workspace/render": { branch: "main", insertions: 7, deletions: 7 },
    });
    using _environment = installFakeEnvironment(colorfulThreads());
    await using _app = await openSidebar({ sidebarRowLayout });
    await vi.waitFor(() => rowOf("login"));

    expect(backgroundOf("login")).toBe(backgroundOf("docs"));
    await openCard("moved");
    // The hover card says so either way, so the row knew of it.
    await expect.element(inCard.text(/checked out on another branch/)).toBeVisible();
    if (showsBranch) {
      expect(colorOf(textIn("moved", "feat/moved"))).toBe(colorOf(textIn("docs", "main")));
    } else {
      expect(rowOf("moved").element().textContent).not.toContain("feat/moved");
    }
    expect(rowOf("plan").element().textContent).not.toContain("Plan ready");
    expect(document.querySelector('[data-sidebar-row] [aria-label*="additions"]')).toBeNull();
    const subagents = rowOf("menu").getByRole("img", { name: /subagents? running/ });
    expect(colorOf(subagents.element())).not.toBe(colorOf(textIn("menu", "Working")));
  },
);

it("turns a sidebar color off in the settings, and all of them back on", async () => {
  using _faces = setup();
  using _colors = withColorsOff();
  using _environment = installFakeEnvironment([approval("login", 3), threadWithHistory("docs", 1)]);
  await using app = await openSidebar({}, "/settings/appearance");
  const toggle = page.getByRole("switch", { name: "Tint the row that needs you" });

  await expect.element(toggle).toBeChecked();
  await toggle.click();
  await expect.element(toggle).not.toBeChecked();
  await expect.element(page.getByRole("switch", { name: "Plan ready" })).toBeChecked();
  await app.router.navigate({ to: "/" });
  await vi.waitFor(() => expect(backgroundOf("login")).toBe(backgroundOf("docs")));

  await app.router.navigate({ to: "/settings/appearance" });
  await page.getByRole("button", { name: "Reset Sidebar colors to default" }).click();
  await expect.element(toggle).toBeChecked();
  await app.router.navigate({ to: "/" });
  await vi.waitFor(() => expect(backgroundOf("login")).not.toBe(backgroundOf("docs")));
});

const linesOf = (name: string) =>
  rowOf(name).element().querySelector<HTMLElement>('[aria-label*="additions"]');

it("keeps a row's uncommitted lines while it is out of view", async () => {
  using _faces = setup();
  using _colors = withColorsOff();
  const names = Array.from({ length: 30 }, (_, index) => `tree${index}`);
  using _checkouts = setFakeCheckouts(
    Object.fromEntries(
      names.map((name) => [`/work/${name}`, { branch: name, insertions: 12, deletions: 3 }]),
    ),
  );
  using _environment = installFakeEnvironment(names.map(inWorktree));
  // Nothing else is on the bottom line, so without the lines the card is shorter.
  await using _app = await openSidebar({ sidebarRowLayout: { hidden: ["environment", "agents"] } });
  await vi.waitFor(() => rowOf("tree0"));
  const rows = [...document.querySelectorAll<HTMLElement>("[data-sidebar-row]")];
  const [first, last] = [rows[0]!, rows.at(-1)!];
  await vi.waitFor(() => expect(first.textContent).toContain("+12"));
  const height = first.getBoundingClientRect().height;
  last.scrollIntoView();
  await vi.waitFor(() => expect(last.textContent).toContain("+12"));

  first.scrollIntoView({ block: "end" });
  expect(first.getBoundingClientRect().height).toBe(height);
  expect(first.textContent).toContain("+12");
});

it.each([208, 320])("never cuts a line count short in a sidebar of %ipx", async (width) => {
  using _faces = setup();
  using _colors = withColorsOff();
  using _width = withStored("chat_thread_sidebar_width", width);
  using _checkouts = setFakeCheckouts({
    "/work/tree": { branch: "feat/tree", insertions: 123_000, deletions: 99_000 },
  });
  using _environment = installFakeEnvironment([inWorktree("tree")]);
  await using _app = await openSidebar({
    sidebarRowLayout: {
      top: ["projectIcon", "projectName", "branch:compact", "spacer", "time"],
      middle: ["title"],
      bottom: ["environment"],
    },
  });
  await vi.waitFor(() => expect(linesOf("tree")).not.toBeNull());
  const counts = linesOf("tree")!.getBoundingClientRect();
  const room = linesOf("tree")!.parentElement!.getBoundingClientRect();
  const isWhole = counts.top < room.bottom && counts.right <= room.right + 0.5;
  const isOutOfSight = counts.top >= room.bottom;
  expect(isWhole || isOutOfSight).toBe(true);
  expect(isWhole).toBe(width === 320);
});

/** The color a stack of translucent ones makes, as sRGB from 0 to 1. */
function blend(colors: readonly string[]) {
  const context = document.createElement("canvas").getContext("2d")!;
  for (const color of colors) {
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
  }
  return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3).map((value) => value / 255);
}
function contrastOf(element: Element) {
  const behind = ["white"];
  const parents: Element[] = [];
  for (let at: Element | null = element; at; at = at.parentElement) parents.unshift(at);
  for (const parent of parents) behind.push(getComputedStyle(parent).backgroundColor);
  const luminance = (rgb: readonly number[]) =>
    rgb
      .map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))
      .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index]!, 0);
  const [text, back] = [blend([...behind, colorOf(element)]), blend(behind)].map(luminance);
  return (Math.max(text!, back!) + 0.05) / (Math.min(text!, back!) + 0.05);
}

it("keeps a tinted row's grey and amber text readable", async () => {
  using _faces = setup();
  using _colors = withColorsOff();
  using _checkouts = setFakeCheckouts({
    "/workspace/render": { branch: "main", insertions: 0, deletions: 0 },
  });
  const broken = threadWithHistory("broken", 1);
  using _environment = installFakeEnvironment([
    withShell(approval("login", 3), { branch: "feat/moved" }),
    withShell(
      { ...unread("broken"), runs: broken.runs.map((run) => ({ ...run, status: "failed" })) },
      { branch: "feat/moved", status: "failed" },
    ),
  ]);
  await using _app = await openSidebar();
  await vi.waitFor(() => rowOf("login"));
  await expect.element(rowOf("login").getByText("feat/moved")).toBeVisible();
  await expect.element(rowOf("broken").getByText("feat/moved")).toBeVisible();
  for (const [name, text] of [
    ["login", "Approval"],
    ["login", "feat/moved"],
    ["login", "Render scenarios"],
    ["broken", "feat/moved"],
    ["broken", "Render scenarios"],
  ] as const) {
    expect.soft(contrastOf(textIn(name, text)), `${text} on ${name}`).toBeGreaterThan(4.5);
  }
  const settle = rowOf("broken").getByRole("button", { name: "Settle thread" });
  expect(contrastOf(settle.element())).toBeGreaterThan(4.5);
});
