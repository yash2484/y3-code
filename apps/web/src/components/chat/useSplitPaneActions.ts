import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useEffectEvent } from "react";

import { useComposerDraftStore } from "../../composerDraftStore";
import { openSplitThread } from "../../splitThreadRoute";
import { readThreadShell } from "../../state/entities";
import {
  clearPendingSplitPaneAction,
  requestSplitPaneAction,
  usePendingSplitPaneAction,
  type SplitPaneAction,
} from "../../threadSplitStore";

/**
 * Makes the thread's pane the active one, then runs `action` in its chat. Not while its first message
 * is being sent: the page of a sent draft is an empty new thread until the server has the thread.
 */
export function useActivateSplitPane(threadRef: ScopedThreadRef) {
  const navigate = useNavigate();
  return (action?: SplitPaneAction) => {
    const draft = useComposerDraftStore.getState().getDraftSessionByRef(threadRef);
    if (draft?.promotedTo != null && readThreadShell(threadRef) === null) return;
    if (action) requestSplitPaneAction(threadRef, action);
    void openSplitThread(navigate, threadRef);
  };
}

/** Runs what another pane asked for once this chat shows that pane's thread. */
export function useSplitPaneActionHandler(
  threadRef: ScopedThreadRef | null,
  onAction: (action: SplitPaneAction) => void,
) {
  const pending = usePendingSplitPaneAction();
  const run = useEffectEvent(onAction);
  const threadKey = threadRef === null ? null : scopedThreadKey(threadRef);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- runs the queued action once the route shows its thread, which only the render after navigation knows
  useEffect(() => {
    if (pending === null || pending.threadKey !== threadKey) return;
    clearPendingSplitPaneAction();
    run(pending.action);
  }, [pending, threadKey]);
}
