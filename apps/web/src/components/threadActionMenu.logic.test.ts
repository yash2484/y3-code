import { describe, expect, it } from "vite-plus/test";

import type { ContextMenuItem } from "@t3tools/contracts/ipc";

import {
  buildSidebarThreadMenuItems,
  buildThreadActionMenuItems,
  type SidebarThreadMenuState,
  type ThreadActionMenuState,
} from "./threadActionMenu.logic";

const baseState: ThreadActionMenuState = {
  canOperate: true,
  branch: null,
  isPinned: false,
  isSettled: false,
  autoSettleEnabled: true,
  isSnoozed: false,
  canSnoozeNow: true,
  isRegeneratingTitle: false,
  isRunning: false,
  hasCompletedRun: true,
  supports: {
    settlement: true,
    autoSettleOptOut: true,
    snooze: true,
    pinning: true,
    titleRegeneration: true,
  },
  snoozePresets: [
    { id: "hour", label: "In 1 hour", whenLabel: "3:00 PM", snoozedUntil: "2026-08-07T15:00:00Z" },
  ],
};

describe("buildThreadActionMenuItems", () => {
  it.each([false, true])(
    "disables both lifecycle directions without permission (reversed: %s)",
    (reversed) => {
      const items = buildThreadActionMenuItems({
        ...baseState,
        canOperate: false,
        isPinned: reversed,
        isSettled: reversed,
        isSnoozed: reversed,
      });
      const expected = reversed
        ? [
            "unpin",
            "unsettle",
            "unsnooze",
            "rename",
            "regenerate-title",
            "auto-settle",
            "archive",
            "delete",
          ]
        : [
            "pin",
            "settle",
            "snooze",
            "rename",
            "regenerate-title",
            "auto-settle",
            "archive",
            "delete",
          ];
      expect(items.filter((item) => item.disabled).map((item) => item.id)).toEqual(expected);
      expect(
        items.find((item) => item.id === "snooze")?.children?.every((child) => child.disabled) ??
          true,
      ).toBe(true);
    },
  );

  it("disables archive, moving and turning into a project while the thread is running", () => {
    const items = buildThreadActionMenuItems({
      ...baseState,
      isRunning: true,
      canTurnIntoProject: true,
      canContinueElsewhere: true,
    });
    expect(items.find((item) => item.id === "archive")?.disabled).toBe(true);
    expect(items.find((item) => item.id === "turn-into-project")?.disabled).toBe(true);
    expect(items.find((item) => item.id === "continue-elsewhere")?.disabled).toBe(true);
  });
});

const sidebarState: SidebarThreadMenuState = {
  ...baseState,
  confirmsDelete: true,
  openInEditorLabel: null,
  revealLabel: null,
  pullRequestNumber: null,
};

describe("buildSidebarThreadMenuItems", () => {
  const ids = (items: ReadonlyArray<ContextMenuItem>) => items.map((item) => item.id);
  const find = (items: ReadonlyArray<ContextMenuItem>, id: string) =>
    items.find((item) => item.id === id);

  it("leads with status tiles, then where the work is, then edits, then removal", () => {
    const items = buildSidebarThreadMenuItems({
      ...sidebarState,
      grouped: false,
      branch: "main",
      openInEditorLabel: "Open in VS Code",
      revealLabel: "Reveal in File Explorer",
      pullRequestNumber: 128,
    });
    expect(ids(items)).toEqual([
      "pin",
      "snooze",
      "settle",
      "mark-unread",
      "open-editor",
      "open-file-manager",
      "new-thread-on-branch",
      "open-pull-request",
      "rename",
      "copy",
      "more",
      "archive",
      "delete",
    ]);
    expect(items.filter((item) => item.tile).map((item) => item.id)).toEqual([
      "pin",
      "snooze",
      "settle",
      "mark-unread",
    ]);
    expect(items.filter((item) => item.separatorBefore).map((item) => item.id)).toEqual([
      "open-editor",
      "rename",
      "archive",
    ]);
    expect(find(items, "open-pull-request")?.detail).toBe("#128");
    expect(ids(find(items, "copy")?.children ?? [])).toEqual([
      "copy-thread",
      "copy-thread-id",
      "copy-branch",
      "copy-path",
    ]);
    expect(ids(find(items, "more")?.children ?? [])).toEqual(["regenerate-title", "group"]);
  });

  it("leaves out ways to the work that this thread does not have", () => {
    const items = ids(buildSidebarThreadMenuItems(sidebarState));
    for (const id of [
      "stop",
      "open-editor",
      "open-file-manager",
      "new-thread-on-branch",
      "open-pull-request",
    ]) {
      expect(items).not.toContain(id);
    }
  });

  it("offers Stop only while running, and keeps every tile in place", () => {
    const idle = buildSidebarThreadMenuItems(sidebarState);
    const running = buildSidebarThreadMenuItems({
      ...sidebarState,
      isRunning: true,
      canSnoozeNow: false,
    });
    expect(ids(running)).toContain("stop");
    const tiles = (items: ReadonlyArray<ContextMenuItem>) => ids(items.filter((item) => item.tile));
    expect(tiles(running)).toEqual(tiles(idle));
    expect(find(running, "mark-unread")?.disabled).toBe(true);
    expect(find(running, "snooze")?.disabled).toBe(true);
    expect(find(running, "archive")?.disabled).toBe(true);
  });

  it("gives every action an icon, also inside submenus", () => {
    const iconless = (items: ReadonlyArray<ContextMenuItem>): string[] =>
      items.flatMap((item) => [
        ...(item.icon || item.id.startsWith("snooze:") ? [] : [item.id]),
        ...iconless(item.children ?? []),
      ]);
    expect(
      iconless(
        buildSidebarThreadMenuItems({
          ...sidebarState,
          isRunning: true,
          grouped: true,
          branch: "main",
          openInEditorLabel: "Open in VS Code",
          revealLabel: "Reveal in File Explorer",
          pullRequestNumber: 128,
          canSplit: true,
          canPopout: true,
          canMoveWorkspace: true,
          canTurnIntoProject: true,
          canContinueElsewhere: true,
          canShareWithGuest: true,
        }),
      ),
    ).toEqual([]);
  });

  it("keeps guest sharing, copying and triage open to read-only clients", () => {
    const items = buildSidebarThreadMenuItems({
      ...sidebarState,
      canOperate: false,
      canTriage: true,
      grouped: false,
      branch: "main",
      isRunning: true,
      openInEditorLabel: "Open in VS Code",
      revealLabel: "Reveal in File Explorer",
      pullRequestNumber: 128,
      canShareWithGuest: true,
      canContinueElsewhere: true,
      canMoveWorkspace: true,
    });
    const disabled = (list: ReadonlyArray<ContextMenuItem>): string[] =>
      list.flatMap((item) => [
        ...(item.disabled ? [item.id] : []),
        ...disabled(item.children ?? []),
      ]);
    expect(disabled(items)).toEqual([
      "pin",
      // No finished run to mark, whatever this client may do.
      "mark-unread",
      "stop",
      "open-editor",
      "open-file-manager",
      "rename",
      "regenerate-title",
      "group",
      "move-workspace",
      "continue-elsewhere",
      "archive",
      "delete",
    ]);
  });
});
