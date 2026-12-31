import type * as Context from "effect/Context";
import { page, userEvent } from "vite-plus/test/browser";
import { expect, it, vi } from "vite-plus/test";

import "~/index.css";
import "~/components/ChatView";
import {
  CODEX_PROVIDER,
  ENVIRONMENT_ID,
  type FakeDriver,
  installFakeEnvironment,
  threadWithHistory,
} from "../../test/fakeEnvironment";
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

const SKILLS = [
  ["benchmark", "Measure speed before and after a change"],
  ["brainstorming", "Talk a design through together"],
  ["codebase-design", "Design deeper, simpler modules"],
  ["humanizer", "Make text sound like a person wrote it"],
  ["impeccable", "Design, critique or polish a screen"],
  ["prototype", "Build a throwaway to answer a question"],
  ["research", "Look a question up in primary sources"],
] as const;
const PROVIDER = {
  ...CODEX_PROVIDER,
  slashCommands: ["review", "init", "status", "mcp"].map((name) => ({
    name,
    description: `Run ${name}`,
  })),
  skills: SKILLS.map(([name, description]) => ({
    name,
    description,
    path: `/home/me/.codex/skills/${name}/SKILL.md`,
    scope: "user",
    enabled: true,
  })),
};

async function openChat() {
  await page.viewport(1280, 860);
  localStorage.removeItem("t3code:slash-menu-picks:v1");
  const environment = installFakeEnvironment([threadWithHistory("one", 1)], {
    acceptCommands: true,
    providers: [PROVIDER],
  });
  const app = await openApp(`/${ENVIRONMENT_ID}/one`);
  const box = page.getByRole("textbox", { name: /message/i }).first();
  await userEvent.click(box);
  // Drafts outlive a test.
  await userEvent.keyboard("{Control>}a{/Control}{Backspace}");
  return {
    async [Symbol.asyncDispose]() {
      await app[Symbol.asyncDispose]();
      environment[Symbol.dispose]();
    },
  };
}
const menu = page.getByRole("listbox", { name: "Commands" });
const names = () =>
  menu
    .getByRole("option")
    .elements()
    .map((option) => option.querySelector("span > span")?.textContent);
const highlighted = () =>
  document.querySelector('[role="option"][aria-selected="true"] span > span')?.textContent;
it("groups skills and commands, and opens the rest of a section in place", async () => {
  await using _app = await openChat();
  await userEvent.keyboard("/");
  await expect.element(menu.getByRole("group", { name: "Skills" })).toBeVisible();
  await expect.element(menu.getByRole("group", { name: "Commands" })).toBeVisible();
  expect(names().slice(0, 5)).toEqual([
    "benchmark",
    "brainstorming",
    "codebase-design",
    "humanizer",
    "All skills",
  ]);
  expect(highlighted()).toBe("benchmark");

  await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}{Enter}");
  await vi.waitFor(() => expect(names()).toHaveLength(SKILLS.length + 1));
  expect(names().at(-1)).toBe("research");
  // The way back is on top, but Enter still takes the first skill.
  expect(names()[0]).toBe("All skills");
  expect(highlighted()).toBe("benchmark");
  await userEvent.keyboard("{ArrowUp}{Enter}");
  await vi.waitFor(() => expect(names()).toContain("All commands"));
});

it("moves up what is chosen, and marks the typed part of a name", async () => {
  await using _app = await openChat();
  await userEvent.keyboard("/res");
  await vi.waitFor(() => expect(names()[0]).toBe("research"));
  expect(menu.element().querySelector("b")?.textContent).toBe("res");
  await userEvent.keyboard("{Enter}");
  await expect.element(menu).not.toBeInTheDocument();
  await userEvent.keyboard("{Control>}a{/Control}{Backspace}/");
  await vi.waitFor(() => expect(names()[0]).toBe("research"));
});

it("goes back to both sections when typing goes on in an open one", async () => {
  await using _app = await openChat();
  await userEvent.keyboard("/");
  await userEvent.click(menu.getByRole("option", { name: "All commands" }));
  await vi.waitFor(() => expect(names()).not.toContain("benchmark"));
  await userEvent.keyboard("b");
  await vi.waitFor(() => expect(names()).toContain("benchmark"));
});
