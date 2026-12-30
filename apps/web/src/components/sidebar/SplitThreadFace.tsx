import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import {
  hasUnseenCompletion,
  resolveThreadListRowStatus,
} from "@t3tools/client-runtime/state/thread-status";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ReactNode } from "react";

import { showsFace } from "../../faces/faces.logic";
import { useFaceMode } from "../../faces/faceSetting";
import { ThreadFace } from "../../faces/ThreadFace";
import { rowMood } from "../../sidebarAgents/rowMood.logic";
import { useQuietThreadShell } from "../../state/entities";
import { useUiStateStore } from "../../uiStateStore";
import { resolveThreadLastVisitedAt } from "../Sidebar.logic";

/** The face the thread has on its own row, for the places that name a split's threads. */
export function SplitThreadFace({
  threadRef,
  fallback = null,
}: {
  threadRef: ScopedThreadRef;
  /** Shown while the thread has no face. */
  fallback?: ReactNode;
}) {
  const thread = useQuietThreadShell(threadRef);
  const { mode } = useFaceMode();
  const localLastVisitedAt = useUiStateStore(
    (state) => state.threadLastVisitedAtById[scopedThreadKey(threadRef)],
  );
  if (thread === null) return fallback;
  const lastVisitedAt = resolveThreadLastVisitedAt(thread.lastVisitedAt, localLastVisitedAt);
  const mood = rowMood({
    status: resolveThreadListRowStatus({ ...thread, lastVisitedAt }),
    isUnread: hasUnseenCompletion({ ...thread, lastVisitedAt }),
    lastRun: thread.latestRun?.status,
  });
  return showsFace(mode, mood) ? (
    <ThreadFace seed={thread.id} mood={mood} className="size-[22px]" />
  ) : (
    fallback
  );
}
