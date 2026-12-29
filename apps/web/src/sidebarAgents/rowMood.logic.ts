import type { ThreadListStatus } from "@t3tools/client-runtime/state/thread-status";

import type { FaceMood } from "../faces/faces.logic";

const MOODS: Record<Exclude<ThreadListStatus, "ready">, FaceMood> = {
  // Only a thread with an agent at work reports its lost connection.
  connecting: "working",
  reconnecting: "working",
  offline: "working",
  preparing: "working",
  working: "working",
  waiting: "working",
  approval: "asks",
  input: "asks",
  action: "asks",
  request: "asks",
  failed: "failed",
  limited: "failed",
};

/** What the face on a thread's row shows, which is what the thread's face on Home shows. */
export function rowMood(row: {
  readonly status: ThreadListStatus;
  readonly isUnread: boolean;
  /** How the thread's last run ended. A failed one can leave the row itself "ready". */
  readonly lastRun: string | undefined;
}): FaceMood {
  if (row.status !== "ready") return MOODS[row.status];
  if (!row.isUnread) return "idle";
  return row.lastRun === "failed" ? "failed" : "done";
}

/** Whether a thread's hover card starts with what its agent does or asks. */
export const isLiveMood = (mood: FaceMood) => mood === "working" || mood === "asks";
