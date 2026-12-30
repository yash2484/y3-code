import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useGT } from "gt-react";
import { useEffect, useEffectEvent } from "react";

import { ComposerHandleContext } from "../../composerHandleContext";
import type { SideChatParentPanel } from "../../lib/sideChatPane";
import { showPanelOnPage } from "../../rightPanelStore";
import { useQuietThreadShell } from "../../state/entities";
import { useEnvironmentQuery } from "../../state/query";
import { useEnvironmentShellStatus } from "../../state/shell";
import { threadFamilies } from "../../state/threads";
import { useThreadPopout } from "../../threadPopoutStore";
import { isThreadRouteSnapshotAuthoritative } from "../../threadRoutes";
import ChatView from "../ChatView";
import { PoppedOutThreadState } from "../ThreadPopoutHost";
import { useOpenThreadFamily } from "../ThreadRouteView";
import { BackgroundThreadContext } from "./backgroundThread";
import { useActivateSplitPane } from "./useSplitPaneActions";

/** A whole chat in a pane that is not the active one. */
export function EmbeddedThread({ threadRef }: { readonly threadRef: ScopedThreadRef }) {
  const gt = useGT();
  const activate = useActivateSplitPane(threadRef);
  const shell = useQuietThreadShell(threadRef);
  const shellLive = isThreadRouteSnapshotAuthoritative(
    useEnvironmentShellStatus(threadRef.environmentId),
  );
  // The shell can omit a settled thread, so only the thread's family says whether it is gone.
  const missing = shellLive && shell === null;
  useOpenThreadFamily(threadRef, missing);
  const family = useEnvironmentQuery(
    missing ? threadFamilies.familyAtom(threadRef.environmentId, threadRef.threadId) : null,
  );
  const poppedOut = useThreadPopout(threadRef) !== undefined;
  const panel: SideChatParentPanel = {
    hostRef: threadRef,
    openToolDiff: (target) => activate({ kind: "tool-diff", target }),
    runShellCommand: (command) => activate({ kind: "shell-command", command }),
    openSurface: (surface) => activate({ kind: "surface", surface }),
  };
  const { environmentId, threadId } = threadRef;
  const showPanel = useEffectEvent(() => activate());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers with the panel store: a file or subagent opened from this pane would stay out of sight until the pane is active
  useEffect(() => {
    if (poppedOut) return;
    return showPanelOnPage({ environmentId, threadId }, () => showPanel());
  }, [environmentId, poppedOut, threadId]);
  if (poppedOut) return <PoppedOutThreadState threadRef={threadRef} />;
  return shell === null ? (
    <p className="p-3 text-xs text-muted-foreground" role="status">
      {family.error ??
        (family.isSuccess && !family.isPending
          ? gt`This thread is no longer there.`
          : gt`Loading the thread…`)}
    </p>
  ) : (
    <BackgroundThreadContext value>
      <ComposerHandleContext value={null}>
        <ChatView
          environmentId={threadRef.environmentId}
          threadId={threadRef.threadId}
          routeKind="server"
          embedded={panel}
        />
      </ComposerHandleContext>
    </BackgroundThreadContext>
  );
}
