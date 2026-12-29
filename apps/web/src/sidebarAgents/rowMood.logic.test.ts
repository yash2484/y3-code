import { describe, expect, it } from "vite-plus/test";

import { rowMood } from "./rowMood.logic";

describe("rowMood", () => {
  it.each([
    { status: "working", isUnread: true, lastRun: "completed", mood: "working" },
    { status: "offline", isUnread: false, lastRun: undefined, mood: "working" },
    { status: "approval", isUnread: true, lastRun: "completed", mood: "asks" },
    { status: "action", isUnread: false, lastRun: "waiting", mood: "asks" },
    { status: "limited", isUnread: false, lastRun: "failed", mood: "failed" },
    { status: "ready", isUnread: true, lastRun: "completed", mood: "done" },
    { status: "ready", isUnread: true, lastRun: "failed", mood: "failed" },
    { status: "ready", isUnread: false, lastRun: "failed", mood: "idle" },
  ] as const)("$status, unread $isUnread, last run $lastRun: $mood", ({ mood, ...row }) => {
    expect(rowMood(row)).toBe(mood);
  });
});
