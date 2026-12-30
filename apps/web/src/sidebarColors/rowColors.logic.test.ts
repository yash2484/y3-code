import { describe, expect, it } from "vite-plus/test";

import { needsYouTint } from "./rowColors.logic";

describe("needsYouTint", () => {
  it.each([
    { mood: "asks", isLimited: false, tint: "amber" },
    { mood: "failed", isLimited: false, tint: "red" },
    { mood: "failed", isLimited: true, tint: "amber" },
    { mood: "working", isLimited: false, tint: null },
    { mood: "done", isLimited: false, tint: null },
    { mood: "idle", isLimited: false, tint: null },
  ] as const)("$mood, at its usage limit $isLimited: $tint", ({ mood, isLimited, tint }) => {
    expect(needsYouTint(mood, isLimited)).toBe(tint);
  });
});
