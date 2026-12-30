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
