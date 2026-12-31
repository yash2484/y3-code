import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import { page, userEvent } from "vite-plus/test/browser";
import { expect, it, vi } from "vite-plus/test";

import "~/index.css";
import "~/components/ChatView";
import { tool } from "../../test/fakeAgents";
import {
  answerRpc,
  ENVIRONMENT_ID,
  type FakeDriver,
  type FakeThread,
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

/** A picture for each file name, drawn here because the test server has no files of an agent. */
function servePictures(): Disposable {
  const rpc = answerRpc(
    WS_METHODS.assetsCreateUrl,
    ({ resource }: { resource: { path: string } }) =>
      Effect.succeed({
        relativeUrl: `/api/assets/token/${resource.path.split("/").at(-1)}`,
        expiresAt: Number.MAX_SAFE_INTEGER,
      }),
  );
  const { setAttribute } = HTMLImageElement.prototype;
  const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src")!;
  // React sets both the attribute and the property.
  Object.defineProperty(HTMLImageElement.prototype, "src", {
    ...src,
    set(this: HTMLImageElement, value: string) {
      this.setAttribute("src", value);
    },
  });
  HTMLImageElement.prototype.setAttribute = function (name, value) {
    const file = name === "src" && !value.includes("deleted") && value.split("/token/")[1];
    const hue = file ? (file.charCodeAt(0) * 47) % 360 : 0;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="800"><rect width="1280" height="800" fill="hsl(${hue} 45% 88%)"/><rect width="300" height="800" fill="hsl(${hue} 45% 40%)"/><rect x="380" y="120" width="620" height="60" fill="hsl(${hue} 40% 25%)"/><rect x="380" y="260" width="800" height="380" rx="24" fill="#fff"/></svg>`;
    setAttribute.call(this, name, file ? `data:image/svg+xml,${encodeURIComponent(svg)}` : value);
  };
  return {
    [Symbol.dispose]() {
      rpc[Symbol.dispose]();
      HTMLImageElement.prototype.setAttribute = setAttribute;
      Object.defineProperty(HTMLImageElement.prototype, "src", src);
    },
  };
}

/** A finished turn that ran a command, then opened these pictures. */
function lookedAt(name: string, files: ReadonlyArray<string>): FakeThread {
  const thread = threadWithHistory(name, 1);
  const [question, answer] = thread.items;
  return {
    ...thread,
    items: [
      question!,
      tool(thread, "test", "command_execution", { ordinal: 2, input: "vp test", exitCode: 0 }),
      ...files.map((file, index) =>
        tool(thread, file, "dynamic_tool", {
          ordinal: 3 + index,
          toolName: "Read",
          viewedImagePath: `/workspace/shots/${file}`,
          input: { file_path: `/workspace/shots/${file}` },
        }),
      ),
      { ...answer!, ordinal: 90 },
    ],
  };
}

async function openThread(thread: FakeThread) {
  await page.viewport(1280, 860);
  const pictures = servePictures();
  const environment = installFakeEnvironment([thread], { acceptCommands: true });
  const app = await openApp(`/${ENVIRONMENT_ID}/${thread.id}`);
  return {
    async [Symbol.asyncDispose]() {
      await app[Symbol.asyncDispose]();
      environment[Symbol.dispose]();
      pictures[Symbol.dispose]();
    },
  };
}
const row = (kind: string) =>
  page.elementLocator(document.querySelector<HTMLElement>(`[data-timeline-row-kind="${kind}"]`)!);
const thumbs = (kind: string) => row(kind).getByRole("button", { name: /^Preview / });

it("keeps the pictures on the folded turn, then on the group, then on each line", async () => {
  await using _app = await openThread(lookedAt("menu", ["dark.png", "light.png", "deleted.png"]));
  await vi.waitFor(() => expect(thumbs("turn-fold").elements()).toHaveLength(2));

  await userEvent.click(row("turn-fold").getByRole("button", { expanded: false }));
  await vi.waitFor(() => expect(thumbs("work-toggle").elements()).toHaveLength(2));
  expect(thumbs("turn-fold").elements()).toHaveLength(0);

  await userEvent.click(row("work-toggle").getByRole("button", { expanded: false }));
  await vi.waitFor(() => expect(thumbs("work").elements()).toHaveLength(2));
  expect(thumbs("work-toggle").elements()).toHaveLength(0);
});

it("opens the picture that was clicked, and pages to the others", async () => {
  await using _app = await openThread(lookedAt("sizes", ["dark.png", "light.png", "phone.png"]));
  await vi.waitFor(() => expect(thumbs("turn-fold").elements()).toHaveLength(3));
  await userEvent.click(thumbs("turn-fold").nth(1));
  const dialog = page.getByRole("dialog");
  await expect.element(dialog.getByRole("img", { name: "light.png" })).toBeVisible();
  // The fold itself stays closed.
  expect(document.querySelector('[data-timeline-row-kind="work-toggle"]')).toBeNull();
  await userEvent.keyboard("{ArrowRight}");
  await expect.element(dialog.getByRole("img", { name: "phone.png" })).toBeVisible();
  await userEvent.keyboard("{Escape}");
});

it("counts the pictures that do not fit, and opens the first of them", async () => {
  const files = ["a.png", "b.png", "c.png", "d.png", "e.png", "f.png", "g.png"];
  await using _app = await openThread(lookedAt("many", files));
  await vi.waitFor(() => expect(thumbs("turn-fold").elements()).toHaveLength(4));
  await userEvent.click(page.getByRole("button", { name: "Show 3 more pictures" }));
  await expect.element(page.getByRole("dialog").getByRole("img", { name: "e.png" })).toBeVisible();
  await userEvent.keyboard("{Escape}");
});
