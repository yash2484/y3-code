import { scopedThreadKey, scopeProjectRef } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { ChevronDownIcon, ChevronRightIcon, Grid2x2Icon, XIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { cn } from "../../lib/utils";
import { useProject, useQuietThreadShell } from "../../state/entities";
import { useComposerDraftStore } from "../../composerDraftStore";
import { openLaunchThread, openSplitThread } from "../../splitThreadRoute";
import { textDirection } from "../../textDirection";
import {
  closeSplit,
  exitSplit,
  takeLaunchThread,
  useShownSplitThread,
  useSplitMembers,
  useSplitPlace,
} from "../../threadSplitStore";
import { useUiStateStore } from "../../uiStateStore";
import { startSplitPaneDrag } from "../chat/splitPaneDrag";
import { ProjectFavicon } from "../ProjectFavicon";
import { resolveThreadLastVisitedAt } from "../Sidebar.logic";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { SidebarGroup } from "../ui/sidebar";
import { resolveSidebarThreadStatus, TopStatusIcon } from "./SidebarThreadRow";
import { SplitThreadFace } from "./SplitThreadFace";
import { SplitPlaceIcon } from "./SplitPlaceIcon";

/**
 * The split's threads together above the projects, which still list them. It stays while another
 * thread is open, as the way back to the split.
 */
export function SidebarSplitGroup() {
  const gt = useGT();
  const navigate = useNavigate();
  const members = useSplitMembers();
  const shown = useShownSplitThread();
  const openThreadKey = shown ? scopedThreadKey(shown) : null;
  const [collapsed, setCollapsed] = useState(false);
  const router = useRouter();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the app starts on its first page, so the split that was open when it closed is opened once the router runs
  useEffect(() => {
    const ref = takeLaunchThread();
    if (ref) openLaunchThread(router, navigate, ref);
  }, [navigate, router]);
  if (members.length === 0) return null;
  const open = (ref: ScopedThreadRef) => void openSplitThread(navigate, ref);
  const close = (ref: ScopedThreadRef) => {
    const key = scopedThreadKey(ref);
    closeSplit(ref);
    const next = members.find((member) => scopedThreadKey(member) !== key);
    if (key === openThreadKey && next) open(next);
  };
  const Chevron = collapsed ? ChevronRightIcon : ChevronDownIcon;
  return (
    <SidebarGroup data-sidebar-split-group role="group" aria-label={gt`Split view`}>
      <div className="group/split-header flex h-8 items-center rounded-(--control-radius) pr-1 hover:bg-sidebar-row-hover">
        <button
          type="button"
          aria-expanded={!collapsed}
          onClick={() => setCollapsed(!collapsed)}
          className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-(--control-radius) px-(--sidebar-row-content-inset) text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          <Grid2x2Icon aria-hidden className="size-4 shrink-0 text-primary" />
          <span className="min-w-0 flex-1 truncate text-sm font-medium text-sidebar-foreground/90">
            {gt`Split view`}
          </span>
          <span className="text-xs text-sidebar-muted-foreground tabular-nums">
            {members.length}
          </span>
          <Chevron aria-hidden className="size-3.5 shrink-0 text-sidebar-muted-foreground" />
        </button>
        <span className="hidden group-focus-within/split-header:flex group-hover/split-header:flex">
          <Button
            variant="ghost-muted"
            size="icon-xs"
            aria-label={gt`Exit split view`}
            onClick={exitSplit}
          >
            <XIcon />
          </Button>
        </span>
      </div>
      {collapsed ? null : (
        <ul className="flex flex-col">
          {members.map((ref) => {
            const key = scopedThreadKey(ref);
            return (
              <SplitRow
                key={key}
                threadRef={ref}
                isOpen={key === openThreadKey}
                onOpen={() => open(ref)}
                onClose={() => close(ref)}
              />
            );
          })}
        </ul>
      )}
    </SidebarGroup>
  );
}

function SplitRow({
  threadRef,
  isOpen,
  onOpen,
  onClose,
}: {
  threadRef: ScopedThreadRef;
  isOpen: boolean;
  onOpen: () => void;
  onClose: () => void;
}) {
  const gt = useGT();
  const key = scopedThreadKey(threadRef);
  const shell = useQuietThreadShell(threadRef);
  const draft = useComposerDraftStore((store) => store.getDraftSessionByRef(threadRef));
  const projectId = shell?.projectId ?? draft?.projectId;
  const project = useProject(
    projectId === undefined ? null : scopeProjectRef(threadRef.environmentId, projectId),
  );
  const localLastVisitedAt = useUiStateStore((state) => state.threadLastVisitedAtById[key]);
  const isOnScreen = useSplitPlace(threadRef) !== null;
  const status = shell
    ? resolveSidebarThreadStatus(
        shell,
        resolveThreadLastVisitedAt(shell.lastVisitedAt, localLastVisitedAt),
        null,
        gt,
      ).topStatus
    : null;
  const title = shell?.title || (shell === null && draft ? gt`New thread` : gt`Untitled thread`);
  return (
    <li
      data-split-row={key}
      data-split-row-label={project ? `${project.title} / ${title}` : title}
      className={cn(
        "group/split-row flex h-9 list-none items-center rounded-md pr-1 text-sidebar-foreground hover:bg-sidebar-row-hover",
        isOpen && "bg-sidebar-row-hover",
      )}
    >
      <SharedTooltipTrigger
        side="right"
        label={project ? `${project.title} / ${title}` : title}
        render={
          <button
            type="button"
            aria-current={isOpen ? "page" : undefined}
            onClick={onOpen}
            onPointerDown={(event) => {
              if (isOnScreen) startSplitPaneDrag(event.nativeEvent, threadRef, title);
            }}
            className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-md px-(--sidebar-row-content-inset) text-left outline-none select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          />
        }
      >
        <span className="flex size-4 shrink-0 items-center justify-center">
          {isOnScreen ? (
            <SplitPlaceIcon threadRef={threadRef} />
          ) : (
            <Grid2x2Icon aria-hidden className="size-3.5 text-sidebar-muted-foreground/60" />
          )}
        </span>
        <SplitThreadFace
          threadRef={threadRef}
          fallback={
            project ? <ProjectFavicon project={project} className="size-4 shrink-0" /> : null
          }
        />
        <span
          className={cn("min-w-0 flex-1 truncate text-sm", isOpen && "font-medium")}
          dir={textDirection(title)}
        >
          {title}
        </span>
        {/* Only the icon: the word would leave little of the name, and the thread's own row has it. */}
        {status ? (
          <span className={cn("shrink-0", status.className)}>
            <TopStatusIcon icon={status.icon} />
            <span className="sr-only">{status.label}</span>
          </span>
        ) : null}
      </SharedTooltipTrigger>
      <span className="hidden group-focus-within/split-row:flex group-hover/split-row:flex">
        <Button variant="ghost-muted" size="icon-xs" aria-label={gt`Close`} onClick={onClose}>
          <XIcon />
        </Button>
      </span>
    </li>
  );
}
