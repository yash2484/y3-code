import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { isScratchProject } from "@t3tools/client-runtime/state/projects";
import { useRouter } from "@tanstack/react-router";
import * as Atom from "effect/reactivity/Atom";
import { msg, part, plural, T, useGT, useMessages } from "gt-react";
import { type ReactNode, useId } from "react";

import { RelativeTime } from "../components/RelativeTime";
import { SidebarInset } from "../components/ui/sidebar";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "../components/WorkspaceBreadcrumb";
import { WorkspacePageContainer } from "../components/WorkspacePageContainer";
import { WorkspacePageHeader } from "../components/WorkspacePageHeader";
import { isElectron } from "../env";
import { useNowMinute } from "../hooks/useNowMinute";
import { useScratchProject } from "../hooks/useScratchProject";
import { cn } from "../lib/utils";
import { workspaceAreaProps } from "../lib/workspaceFocus";
import { lastReplyAtom } from "../needsYouCard/lastReply";
import { useAllEnvironmentShellsBootstrapped } from "../state/entities";
import { environmentProjects } from "../state/projects";
import { environmentThreadDetails, environmentThreadShells } from "../state/threads";
import { isUrgent, openThreads, type WaitingKind } from "./updates.logic";
import { NEXT_WAITING_SHORTCUT, openThread } from "./updatesState";

const WAITING_LABEL: Record<WaitingKind, string> = {
  approval: msg("Needs approval"),
  question: msg("Has a question"),
  other: msg("Needs you"),
  failed: msg("Stopped with an error"),
  limited: msg("Usage limit reached"),
  finished: msg("Finished, not read yet"),
};

// Each row's text needs its thread loaded and kept live, so a very long list shows it on the first ones.
const MAX_ROWS_WITH_TEXT = 20;
const NOT_LOADED = Atom.make(null);

export function UpdatesPage() {
  const gt = useGT();
  const m = useMessages();
  const now = Date.parse(useNowMinute());
  const threads = useAtomValue(environmentThreadShells.navigationThreadShellsAtom);
  const { waiting, working, quiet } = openThreads(threads, now);
  const count = waiting.length;
  const isEmpty = count + working.length + quiet.length === 0;
  // Nothing is listed yet while the threads load, which is not the same as having none.
  const isLoading = !useAllEnvironmentShellsBootstrapped() && isEmpty;

  return (
    <SidebarInset
      {...workspaceAreaProps("updates", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <WorkspacePageHeader electron={isElectron} className="relative bg-background">
        <WorkspaceBreadcrumb ariaLabel={gt`Updates breadcrumb`}>
          <WorkspaceBreadcrumbItem current>
            <h1 className="whitespace-nowrap">
              <T context="page title, what is new in each open thread">Updates</T>
            </h1>
          </WorkspaceBreadcrumbItem>
        </WorkspaceBreadcrumb>
        <p className="min-w-0 truncate text-muted-foreground text-sm">
          {isLoading
            ? null
            : count === 0
              ? gt`Nothing needs you`
              : gt`${plural({ count }, { one: part`${{ count }} thread needs you`, other: part`${{ count }} threads need you` })}`}
        </p>
      </WorkspacePageHeader>
      <div className="topbar-scroll-fade scrollbar-gutter-both min-h-0 flex-1 overflow-y-auto">
        <WorkspacePageContainer>
          <Group title={gt`Needs you`} size={waiting.length}>
            {waiting.map((item, index) => (
              <ThreadRow
                key={scopedThreadKey(item.threadRef)}
                thread={item.thread}
                kind={item.kind}
                loaded={index < MAX_ROWS_WITH_TEXT}
                status={m(WAITING_LABEL[item.kind])}
                tone={isUrgent(item.kind) ? "text-warning-foreground" : "text-success-foreground"}
                at={new Date(item.at).toISOString()}
              />
            ))}
          </Group>
          <Group title={gt`Working`} size={working.length}>
            {working.map((thread, index) => (
              <ThreadRow
                key={`${thread.environmentId}:${thread.id}`}
                thread={thread}
                loaded={waiting.length + index < MAX_ROWS_WITH_TEXT}
                status={gt`Working`}
                tone="text-info-foreground"
                at={thread.updatedAt}
              />
            ))}
          </Group>
          <Group title={gt`Open, nothing new`} size={quiet.length}>
            {quiet.map((thread, index) => (
              <ThreadRow
                key={`${thread.environmentId}:${thread.id}`}
                thread={thread}
                loaded={waiting.length + working.length + index < MAX_ROWS_WITH_TEXT}
                at={thread.updatedAt}
              />
            ))}
          </Group>
          {isLoading ? null : isEmpty ? (
            <p className="py-10 text-center text-muted-foreground text-sm">
              <T>No open threads.</T>
            </p>
          ) : (
            <p className="text-muted-foreground text-xs">
              {gt`${NEXT_WAITING_SHORTCUT} opens the next thread that needs you, from anywhere. Settled threads leave this page.`}
            </p>
          )}
        </WorkspacePageContainer>
      </div>
    </SidebarInset>
  );
}

function Group(props: {
  readonly title: string;
  readonly size: number;
  readonly children: ReactNode;
}) {
  const headingId = useId();
  if (props.size === 0) return null;
  return (
    <section aria-labelledby={headingId}>
      <h2 id={headingId} className="pb-2 font-medium text-muted-foreground text-sm">
        {props.title}
      </h2>
      <ul className="divide-y divide-border border-border border-y">{props.children}</ul>
    </section>
  );
}

function ThreadRow(props: {
  readonly thread: EnvironmentThreadShell;
  readonly loaded: boolean;
  readonly kind?: WaitingKind;
  readonly status?: string;
  readonly tone?: string;
  readonly at: string;
}) {
  const { thread } = props;
  const router = useRouter();
  const projects = useAtomValue(environmentProjects.projectsAtom);
  const { scratchWorkspaceRootFor } = useScratchProject();
  const project = projects.find(
    (candidate) =>
      candidate.environmentId === thread.environmentId && candidate.id === thread.projectId,
  );
  const place =
    project && !isScratchProject(project, scratchWorkspaceRootFor(thread.environmentId) ?? null)
      ? project.title
      : null;
  const threadRef = scopeThreadRef(thread.environmentId, thread.id);
  const reply = useAtomValue(props.loaded ? lastReplyAtom(threadRef) : NOT_LOADED);
  const requests = useAtomValue(
    props.loaded && (props.kind === "approval" || props.kind === "question")
      ? environmentThreadDetails.pendingRequestsAtom(threadRef)
      : NOT_LOADED,
  );
  const ask =
    props.kind === "failed"
      ? thread.source.lastError
      : (requests?.approvals[0]?.detail ?? requests?.userInputs[0]?.questions[0]?.question);
  return (
    <li>
      <button
        type="button"
        className="flex w-full cursor-pointer flex-col gap-1 rounded-md px-3 py-3 text-start outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        onClick={() => openThread(router, threadRef)}
      >
        <span className="flex w-full items-baseline gap-3">
          <span className="min-w-0 flex-1 truncate font-medium text-sm">{thread.title}</span>
          <span className="shrink-0 text-muted-foreground text-xs">
            <RelativeTime timestamp={props.at} />
          </span>
        </span>
        {props.status || place ? (
          <span className="flex gap-2 text-xs">
            {props.status ? (
              <span className={cn("shrink-0", props.tone)}>{props.status}</span>
            ) : null}
            {place ? <span className="truncate text-muted-foreground">{place}</span> : null}
          </span>
        ) : null}
        {ask ? <span className="wrap-anywhere line-clamp-2 text-sm">{ask}</span> : null}
        {reply ? (
          <span className="wrap-anywhere line-clamp-3 text-muted-foreground text-sm">{reply}</span>
        ) : null}
      </button>
    </li>
  );
}
