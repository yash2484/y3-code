import { describe, expect, it } from "vite-plus/test";

import { resolveSidebarRowLayout } from "../components/sidebar/sidebarRowLayout";
import { needsYouTint, withBranchShown } from "./rowColors.logic";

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

describe("withBranchShown", () => {
  const ids = (stored: Parameters<typeof resolveSidebarRowLayout>[0]) => {
    const { bottom, hidden } = withBranchShown(resolveSidebarRowLayout(stored));
    return { bottom: bottom.map((token) => token.id), hidden: hidden.map((token) => token.id) };
  };

  it("puts a hidden branch before the space in the bottom line", () => {
    const { bottom, hidden } = ids({});
    expect(bottom.slice(0, 3)).toEqual(["environment", "branch", "spacer"]);
    expect(hidden).not.toContain("branch");
  });

  it("puts it last in a bottom line without space", () => {
    expect(ids({ bottom: ["agents"], hidden: ["branch"] }).bottom.at(-1)).toBe("branch");
  });

  it("leaves a branch that is shown where it is", () => {
    const { bottom } = ids({ top: ["branch", "title"] });
    expect(bottom).not.toContain("branch");
  });
});
