import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { PendingThreadRequests } from "@t3tools/client-runtime/state/thread-requests";
import { isCompleteTurnItemRow } from "@t3tools/client-runtime/state/threads";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import {
  isOrchestrationV2WorkActive,
  orchestrationV2SubagentDisplayStatus,
} from "@t3tools/contracts/orchestrationV2";
import { part, plural, T, useGT } from "gt-react";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { PortalContainerContext } from "../components/ui/portal-container";
import { SharedTooltipProvider } from "../components/ui/shared-tooltip";
import { useFaceMode } from "../faces/faceSetting";
import { AgentAsk } from "../home/AgentAsk";
import { Activity, Subagents } from "../home/AgentProgress";
import {
  type ActiveThread,
  changedFiles,
  currentActivity,
  currentRunId,
  isDisconnected,
  oldestFirst,
  threadKeyOf,
} from "../home/home.logic";
import { NOT_LOADED, refOf } from "../home/homeParts";
import { homeThreadsAtom } from "../home/homeState";
import { progressNoteAtom } from "../home/progressNote";
import { cn } from "../lib/utils";
import { useEnvironmentConnected } from "../state/environments";
import { useEnvironmentScopeDenied } from "../state/session";
import { environmentThreadDetails } from "../state/threads";

const MAX_SUBAGENTS = 3;
// Longer than a pointer needs to finish a click it had begun.
const SETTLE_MS = 800;

/** The thread as Home lists it while its agent works or asks, or null. */
export function useLiveThread(thread: EnvironmentThreadShell): ActiveThread | null {
  const key = threadKeyOf(thread);
  return useAtomValue(
    homeThreadsAtom,
    ({ active }) => active.find((item) => threadKeyOf(item.thread) === key) ?? null,
  );
}

/** What an agent does and asks, for its thread's hover card. Mounted only while the card is open. */
export function LiveThread(props: { readonly item: ActiveThread; readonly root: string | null }) {
  const threadRef = refOf(props.item.thread);
  const isLoaded = useAtomValue(
    environmentThreadDetails.quietThreadAtom(threadRef),
    (thread) => thread !== null && thread.projection !== null,
  );
  return isLoaded ? (
    <Loaded {...props} />
  ) : (
    <p className="shrink-0 text-muted-foreground text-sm">
      {isDisconnected(props.item.thread) ? (
        <T>Not connected, so this may be out of date</T>
      ) : (
        <T>Loading what it is doing</T>
      )}
    </p>
  );
}

const firstRequestId = (requests: PendingThreadRequests | null) =>
  (oldestFirst(requests?.userInputs ?? [])[0] ?? oldestFirst(requests?.approvals ?? [])[0])
    ?.requestId ?? null;

function Loaded({ item, root }: { readonly item: ActiveThread; readonly root: string | null }) {
  const { thread, waiting } = item;
  const gt = useGT();
  const { mode } = useFaceMode();
  const threadRef = refOf(thread);
  const runId = currentRunId(thread);
  const projection =
    useAtomValue(environmentThreadDetails.quietThreadAtom(threadRef))?.projection ?? null;
  const requests = useAtomValue(environmentThreadDetails.pendingRequestsAtom(threadRef));
  const note = useAtomValue(runId === null ? NOT_LOADED : progressNoteAtom(threadRef, runId)) ?? "";
  const requestId = firstRequestId(requests);
  // The request the card opened with. Any other came up under the pointer.
  const [openedWith] = useState(requestId);
  const isAsking = requestId !== null || waiting?.kind === "other";
  const rows = projection?.visibleTurnItems ?? [];
  const activity = isAsking ? null : currentActivity(rows, runId);
  const files = changedFiles(rows, null, runId, root);
  const count = files.shown.length + files.more;
  const working = (projection?.subagents ?? []).filter((subagent) =>
    isOrchestrationV2WorkActive(orchestrationV2SubagentDisplayStatus(subagent)),
  );
  const isOffline = isDisconnected(thread);
  const hasActivity = activity !== null && isCompleteTurnItemRow(activity);
  return (
    <>
      {isAsking ? (
        <Asking
          key={requestId ?? "chat"}
          item={item}
          requests={requests}
          note={note}
          isLate={requestId !== openedWith}
        />
      ) : note ? (
        <Note>{note}</Note>
      ) : null}
      {hasActivity || count > 0 || working.length > 0 || isOffline ? (
        // Gives way before the request does, whose buttons would move with it.
        <div className="-mt-2 min-h-0 shrink-[9999] overflow-y-auto text-sm">
          <div className="flex flex-col gap-2 pt-2">
            {hasActivity ? <Activity row={activity} root={root} /> : null}
            {count > 0 ? (
              <p className="text-muted-foreground">
                {gt`${plural({ count }, { one: part`${{ count }} file changed`, other: part`${{ count }} files changed` })}`}
              </p>
            ) : null}
            {working.length > 0 ? (
              <Subagents working={working} faces={mode} limit={MAX_SUBAGENTS} />
            ) : null}
            {isOffline ? (
              <p className="text-muted-foreground">
                <T>Not connected, so this may be out of date</T>
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  );
}

const Note = ({ children }: { readonly children: string }) => (
  <p dir="auto" className="wrap-anywhere line-clamp-4 shrink-0 text-pretty text-sm">
    {children}
  </p>
);

/**
 * One request, with the note as it was when the request came up. Whatever loads or changes later
 * goes below the buttons, in a card that keeps its height, so they stay where the pointer goes.
 */
function Asking(props: {
  readonly item: ActiveThread;
  readonly requests: PendingThreadRequests | null;
  readonly note: string;
  /** It took the place of what the card showed, so a click on its way was not meant for it. */
  readonly isLate: boolean;
}) {
  const [note] = useState(props.note);
  const [isReady, setReady] = useState(!props.isLate);
  const [layer, setLayer] = useState<HTMLElement | null>(null);
  const section = useRef<HTMLDivElement>(null);
  const focusedBefore = useRef<HTMLElement | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a timer lets a click meant for the request before this one pass
  useEffect(() => {
    if (isReady) return;
    const timer = setTimeout(() => setReady(true), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [isReady]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures the card once the request is laid out
  useEffect(() => {
    const card = section.current?.closest<HTMLElement>("[data-thread-hover-card]");
    if (!card) return;
    const frame = requestAnimationFrame(() => {
      const { offsetHeight: before, offsetWidth } = card;
      card.style.height = "auto";
      card.style.height = `${Math.max(before, card.offsetHeight)}px`;
      card.style.width = `${offsetWidth}px`;
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the menu takes the focus, which would be lost when the request leaves the page
  useEffect(
    () => () => {
      if (document.activeElement === document.body) {
        focusedBefore.current?.focus({ preventScroll: true });
      }
    },
    [],
  );
  return (
    <div
      ref={section}
      className="relative flex min-h-0 flex-col"
      // A press leaves the focus where the user was typing.
      onMouseDown={(event) => {
        if (event.target instanceof Element && event.target.closest("button")) {
          event.preventDefault();
        }
      }}
      onFocus={({ currentTarget, relatedTarget }) => {
        if (relatedTarget instanceof HTMLElement && !currentTarget.contains(relatedTarget)) {
          focusedBefore.current = relatedTarget;
        }
      }}
    >
      <div
        inert={!isReady}
        className={cn("flex min-h-0 flex-col gap-2", isReady ? null : "opacity-64")}
      >
        {note ? <Note>{note}</Note> : null}
        {/* The menu and hints of the buttons belong to this card, not in its place or behind it. */}
        <PortalContainerContext value={layer ?? undefined}>
          <SharedTooltipProvider>
            <AgentAsk item={props.item} requests={props.requests} />
          </SharedTooltipProvider>
        </PortalContainerContext>
        <CannotAnswer item={props.item} />
      </div>
      <div ref={setLayer} />
    </div>
  );
}

function CannotAnswer({ item }: { readonly item: ActiveThread }): ReactNode {
  const { environmentId } = item.thread;
  const isConnected = useEnvironmentConnected(environmentId);
  const isDenied = useEnvironmentScopeDenied(environmentId, AuthOrchestrationOperateScope);
  if (isConnected && !isDenied) return null;
  return (
    <p className="shrink-0 text-muted-foreground text-sm">
      {isDenied ? (
        <T>This connection cannot change threads.</T>
      ) : (
        <T>Not connected. You can answer once the connection is back.</T>
      )}
    </p>
  );
}
