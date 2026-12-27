import { expect, it } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { dismissContextMenu, showContextMenuFallback } from "./contextMenuFallback";
import { createLocalApi } from "./localApi";
import { stubGlobal } from "../test/render";

const items = [
  { id: "pin", label: "Pin", icon: "pin", tile: true },
  {
    id: "snooze",
    label: "Snooze",
    icon: "clock",
    tile: true,
    children: [{ id: "hour", label: "In 1 hour" }],
  },
  { id: "unread", label: "Unread", icon: "mail-open", tile: true, disabled: true },
  { id: "settle", label: "Settle", icon: "circle-check", tile: true, detail: "Ctrl+Shift+S" },
  { id: "rename", label: "Rename", icon: "pencil", separatorBefore: true },
  { id: "archive", label: "Archive", icon: "archive" },
];

function openMenu(source?: "keyboard") {
  const picked = showContextMenuFallback(items, { x: 20, y: 20 }, source);
  return { picked, [Symbol.dispose]: () => dismissContextMenu() };
}

const button = (label: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("[data-context-menu] button")].find(
    (entry) => entry.textContent === label,
  )!;
const focused = () => document.activeElement?.textContent;

it("sets tiles side by side above the list", async () => {
  using _menu = openMenu();
  const tiles = ["Pin", "Snooze", "Unread", "Settle"].map((label) =>
    button(label).getBoundingClientRect(),
  );
  expect(new Set(tiles.map((rect) => Math.round(rect.top))).size).toBe(1);
  expect(tiles.map((rect) => Math.round(rect.left))).toEqual(
    tiles.map((rect) => Math.round(rect.left)).toSorted((a, b) => a - b),
  );
  expect(button("Rename").getBoundingClientRect().top).toBeGreaterThanOrEqual(tiles[0]!.bottom);
  expect(button("Settle").getAttribute("aria-label")).toBe("Settle, Ctrl+Shift+S");
});

it("moves across tiles with Left and Right and past them with Up and Down", async () => {
  using _menu = openMenu("keyboard");
  expect(focused()).toBe("Pin");
  await userEvent.keyboard("{ArrowRight}{ArrowRight}");
  // Skips the disabled tile, and Right on a tile never opens its submenu.
  expect(focused()).toBe("Settle");
  await userEvent.keyboard("{ArrowRight}");
  expect(focused()).toBe("Pin");
  await userEvent.keyboard("{ArrowLeft}{ArrowDown}");
  expect(focused()).toBe("Rename");
  await userEvent.keyboard("{ArrowUp}");
  expect(focused()).toBe("Pin");
  await userEvent.keyboard("{ArrowUp}");
  expect(focused()).toBe("Archive");
  await userEvent.keyboard("{ArrowDown}");
  expect(focused()).toBe("Pin");
});

it("opens a tile's submenu under it on click, not on the way past", async () => {
  using menu = openMenu();
  await userEvent.hover(button("Snooze"));
  expect(document.querySelectorAll("[data-context-menu]")).toHaveLength(1);
  await userEvent.click(button("Snooze"));
  const submenu = document.querySelector('[data-context-menu][data-level="1"]')!;
  await expect
    .poll(() => submenu.getBoundingClientRect().top)
    .toBeGreaterThanOrEqual(button("Snooze").getBoundingClientRect().bottom);
  await userEvent.click(button("In 1 hour"));
  expect(await menu.picked).toBe("hour");
});

it("draws the app's own menu on Windows and Linux desktops", async () => {
  for (const platform of ["win32", "linux"]) {
    using _bridge = stubGlobal("desktopBridge", {
      getClientPlatform: () => platform,
      showContextMenu: () => Promise.reject(new Error("opened the native menu")),
    });
    const api = createLocalApi();
    const picked = api.contextMenu.show(items, { x: 20, y: 20 });
    await expect.poll(() => button("Archive")).toBeDefined();
    await userEvent.click(button("Archive"));
    expect(await picked).toBe("archive");
  }
});
