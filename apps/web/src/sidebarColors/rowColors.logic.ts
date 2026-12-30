import type { SidebarRowLayout } from "../components/sidebar/sidebarRowLayout";
import { isLatestRunSettled } from "../session-logic";
import type { SidebarThreadSummary } from "../types";
import type { FaceMood } from "../faces/faces.logic";

export const ROW_COLORS = ["needsYou", "plan", "lines", "branch", "subagents"] as const;
export type RowColor = (typeof ROW_COLORS)[number];

/** Whether an agent has written a plan and waits for the go-ahead. */
export function isPlanReady(
  thread: Pick<
    SidebarThreadSummary,
    | "interactionMode"
    | "hasActionableProposedPlan"
    | "hasPendingUserInput"
    | "latestRun"
    | "runtime"
  >,
): boolean {
  return (
    thread.interactionMode === "plan" &&
    thread.hasActionableProposedPlan &&
    !thread.hasPendingUserInput &&
    isLatestRunSettled(thread.latestRun, thread.runtime)
  );
}

/** A row's background when it is the user's turn. A usage limit is a wait, not a failure. */
export function needsYouTint(mood: FaceMood, isLimited: boolean): "amber" | "red" | null {
  if (mood === "asks" || isLimited) return "amber";
  return mood === "failed" ? "red" : null;
}

/** Moves a hidden branch to where the bottom line's text ends. T3 Code's own layout hides it. */
export function withBranchShown(layout: SidebarRowLayout): SidebarRowLayout {
  const branch = layout.hidden.filter((token) => token.id === "branch");
  const spacer = layout.bottom.findIndex((token) => token.id === "spacer");
  const end = spacer === -1 ? layout.bottom.length : spacer;
  return {
    ...layout,
    bottom: [...layout.bottom.slice(0, end), ...branch, ...layout.bottom.slice(end)],
    hidden: layout.hidden.filter((token) => token.id !== "branch"),
  };
}
