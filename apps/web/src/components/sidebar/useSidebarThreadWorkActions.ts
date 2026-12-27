import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { resolveThreadCurrentPullRequestLink } from "@t3tools/client-runtime/thread-pull-requests";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { EditorId } from "@t3tools/contracts/editor";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { msg, useMessages } from "gt-react";

import { useOpenLink } from "../../browser/useOpenLink";
import { openInEditorMenuLabel } from "../../editorLabels";
import { readPreferredCodeEditor } from "../../editorPreferences";
import { useOpenChangeRequestLink } from "../../lib/openPullRequestLink";
import { readOpensLocally } from "../../remoteOpen";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { environmentServerConfigsAtom } from "../../state/server";
import { shellEnvironment } from "../../state/shell";
import { threadEnvironment } from "../../state/threads";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { revealInFileExplorerLabel } from "../preview/fileExplorerLabel";
import { stackedThreadToast, toastManager } from "../ui/toast";

const PLAIN_CLICK = {
  metaKey: false,
  ctrlKey: false,
  preventDefault: () => {},
  stopPropagation: () => {},
};

/** The thread menu's ways to a thread's work: its folder, its pull request, and stopping it. */
export function useSidebarThreadWorkActions() {
  const m = useMessages();
  const openInEditor = useOrchestrationCommand(shellEnvironment.openInEditor, {
    reportFailure: false,
  });
  const interruptTurn = useOrchestrationCommand(threadEnvironment.interruptTurn, {
    reportFailure: false,
  });
  const openChangeRequest = useOpenChangeRequestLink();
  const openLink = useOpenLink(null);

  const failed = (title: string, error: unknown) => {
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title,
        description: thrownErrorMessage(error, m) ?? m(msg("An error occurred.")),
      }),
    );
  };
  const report = (title: string, result: AtomCommandResult<unknown, unknown>) => {
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      failed(title, squashAtomCommandFailure(result));
    }
  };

  return {
    /** What the menu can offer for the thread now, in the shape its builder takes. */
    readWork: (
      thread: Pick<EnvironmentThreadShell, "environmentId" | "pullRequests">,
      folder: string | null,
    ) => {
      const availableEditors =
        appAtomRegistry.get(environmentServerConfigsAtom).get(thread.environmentId)
          ?.availableEditors ?? [];
      const local = folder !== null && readOpensLocally(thread.environmentId);
      const editor = local ? readPreferredCodeEditor(availableEditors) : null;
      const pullRequest = resolveThreadCurrentPullRequestLink(thread.pullRequests);
      return {
        editor,
        pullRequestUrl: pullRequest?.url ?? null,
        menu: {
          openInEditorLabel: editor === null ? null : openInEditorMenuLabel(editor, m),
          revealLabel:
            local && availableEditors.includes("file-manager")
              ? revealInFileExplorerLabel(navigator.platform, m)
              : null,
          pullRequestNumber: pullRequest?.number ?? null,
        },
      };
    },
    openFolder: async (environmentId: EnvironmentId, folder: string, editor: EditorId) => {
      const result = await openInEditor({
        environmentId,
        input: { cwd: folder, editor, position: {} },
      });
      report(
        editor === "file-manager"
          ? m(msg("Could not open the folder"))
          : m(msg("Could not open the editor")),
        result,
      );
    },
    stop: async (threadRef: ScopedThreadRef) => {
      const result = await interruptTurn({
        environmentId: threadRef.environmentId,
        input: { threadId: threadRef.threadId },
      });
      report(m(msg("Could not stop the thread")), result);
    },
    /** True when it opened in the thread's right panel, which the caller then shows. */
    openPullRequest: (threadRef: ScopedThreadRef, url: string): boolean => {
      if (openChangeRequest(PLAIN_CLICK, url, threadRef)) return true;
      openLink(url).catch((error: unknown) =>
        failed(m(msg("Unable to open pull request link")), error),
      );
      return false;
    },
  };
}
