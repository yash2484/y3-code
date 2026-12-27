import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  formatSubagentDisplayTitle,
  subagentCardPreview,
} from "@t3tools/client-runtime/state/subagent-display";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import {
  isOrchestrationV2WorkActive,
  orchestrationV2SubagentDisplayStatus,
} from "@t3tools/contracts/orchestrationV2";
import { Navigate, useRouter } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import * as Atom from "effect/reactivity/Atom";
import { msg, part, plural, T, useGT, useMessages } from "gt-react";
import { CheckIcon, ChevronRightIcon, CircleAlertIcon, XIcon } from "lucide-react";
import { useId, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { AgentElapsed } from "../components/chat/AgentElapsed";
import { RelativeTime } from "../components/RelativeTime";
import { Button } from "../components/ui/button";
import { SidebarInset } from "../components/ui/sidebar";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "../components/WorkspaceBreadcrumb";
import { WorkspacePageContainer } from "../components/WorkspacePageContainer";
import { WorkspacePageHeader } from "../components/WorkspacePageHeader";
import { isElectron } from "../env";
import { useLocalStorage } from "../hooks/useLocalStorage";
import { cn } from "../lib/utils";
import { workspaceAreaProps } from "../lib/workspaceFocus";
import { lastReplyAtom } from "../needsYouCard/lastReply";
import { useAllEnvironmentShellsBootstrapped, useProjects } from "../state/entities";
import { environmentThreadDetails } from "../state/threads";
import {
  type ActiveThread,
  currentTask,
  headline,
  isDisconnected,
  startedAt,
  type WaitingKind,
  type WaitingThread,
} from "./home.logic";
import {
  HOME_THREAD_ATTRIBUTE,
  homeThreadsAtom,
  openThread,
  removeFromHome,
  restoreToHome,
} from "./homeState";

const WAITING_LABEL: Record<WaitingKind, string> = {
  approval: msg("Needs approval"),
  question: msg("Has a question"),
  other: msg("Needs you"),
  failed: msg("Stopped with an error"),
  limited: msg("Stopped until your usage limit resets"),
  finished: msg("Finished"),
};

const ENDED_OPEN_STORAGE_KEY = "t3code:home-finished-open:v1";
// Each row's text needs its thread loaded and kept live, so a very long list shows it on the first ones.
const MAX_ROWS_WITH_TEXT = 20;
const NOT_LOADED = Atom.make(null);

const refOf = (thread: EnvironmentThreadShell) => scopeThreadRef(thread.environmentId, thread.id);
// Wider than its text, so the focus ring has room inside it.
const FOCUS_RING =
  "-mx-1.5 cursor-pointer rounded-md px-1.5 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";
const ROW_WIDTH = "w-[calc(100%+(--spacing(3)))]";

export function HomePage() {
  const gt = useGT();
  const { active, ended } = useAtomValue(homeThreadsAtom);
  const bootstrapped = useAllEnvironmentShellsBootstrapped();
  const hasProjects = useProjects().length > 0;
  const headingId = useId();

  // The first page shows how to add a project.
  if (bootstrapped && !hasProjects) return <Navigate to="/" replace />;
  return (
    <SidebarInset
      {...workspaceAreaProps("home", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <WorkspacePageHeader electron={isElectron} className="relative bg-background">
        <WorkspaceBreadcrumb ariaLabel={gt`Home breadcrumb`}>
          <WorkspaceBreadcrumbItem current>
            <h1 className="whitespace-nowrap">
              <T context="title of the page the app opens on">Home</T>
            </h1>
          </WorkspaceBreadcrumbItem>
        </WorkspaceBreadcrumb>
      </WorkspacePageHeader>
      <div className="topbar-scroll-fade scrollbar-gutter-both min-h-0 flex-1 overflow-y-auto">
        <WorkspacePageContainer className="gap-10">
          {active.length > 0 ? (
            <section aria-labelledby={headingId}>
              <h2 id={headingId} className="pb-3 font-medium text-muted-foreground text-sm">
                <T context="heading over the agents at work">Working</T>
              </h2>
              <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(17rem,100%),1fr))] items-start gap-x-10 gap-y-7">
                {active.map((item, index) => (
                  <ActiveRow
                    key={scopedThreadKey(refOf(item.thread))}
                    item={item}
                    loaded={index < MAX_ROWS_WITH_TEXT}
                  />
                ))}
              </ul>
            </section>
          ) : // Nothing is listed yet while the threads load, which is not the same as nothing running.
          bootstrapped ? (
            <p className="text-muted-foreground text-sm">
              <T>No agents are working right now.</T>
            </p>
          ) : null}
          <EndedThreads items={ended} firstIndex={active.length} />
        </WorkspacePageContainer>
      </div>
    </SidebarInset>
  );
}

function ActiveRow({ item, loaded }: { readonly item: ActiveThread; readonly loaded: boolean }) {
  const { thread, waiting } = item;
  const gt = useGT();
  const m = useMessages();
  const router = useRouter();
  const threadRef = refOf(thread);
  const task = useAtomValue(
    loaded ? environmentThreadDetails.structureValueAtom(threadRef, currentTask) : NOT_LOADED,
  );
  const requests = useAtomValue(
    loaded && (waiting?.kind === "approval" || waiting?.kind === "question")
      ? environmentThreadDetails.pendingRequestsAtom(threadRef)
      : NOT_LOADED,
  );
  const ask =
    requests?.approvals[0]?.detail ?? requests?.userInputs[0]?.questions[0]?.question ?? null;
  const since = waiting ? new Date(waiting.at).toISOString() : startedAt(thread);
  return (
    <li className="grid grid-cols-[1.125rem_minmax(0,1fr)] gap-x-2.5">
      {waiting ? (
        <CircleAlertIcon aria-hidden className="mt-px size-4.5 text-warning" />
      ) : (
        <ProgressRing step={task?.step ?? null} />
      )}
      <div className="flex min-w-0 flex-col items-start gap-1.5">
        <button
          type="button"
          {...{ [HOME_THREAD_ATTRIBUTE]: "" }}
          className={cn("group/thread flex flex-col gap-0.5 text-start", ROW_WIDTH, FOCUS_RING)}
          onClick={() => openThread(router, threadRef)}
        >
          <span className="flex w-full gap-3 text-muted-foreground text-sm">
            <span className="min-w-0 flex-1 truncate">{thread.title}</span>
            <span className="shrink-0 tabular-nums">
              {task?.step ? (
                <>
                  <span
                    aria-label={gt`Step ${{ number: task.step.number }} of ${{ count: task.step.count }}`}
                  >
                    {task.step.number}/{task.step.count}
                  </span>
                  {since ? " · " : null}
                </>
              ) : null}
              {since ? (
                <AgentElapsed
                  compact
                  agent={{ status: "running", startedAt: since, completedAt: null }}
                />
              ) : null}
            </span>
          </span>
          {task ? (
            <span className="wrap-anywhere line-clamp-2 text-base leading-snug underline-offset-4 group-hover/thread:underline">
              {task.text}
            </span>
          ) : null}
          {!waiting && isDisconnected(thread) ? (
            <span className="text-muted-foreground text-sm">
              <T>Not connected, so this may be out of date</T>
            </span>
          ) : null}
          {waiting ? (
            <span className="wrap-anywhere line-clamp-2 pt-1 text-sm text-warning-foreground">
              {ask
                ? gt`${{ status: m(WAITING_LABEL[waiting.kind]) }}: ${{ ask }}`
                : m(WAITING_LABEL[waiting.kind])}
            </span>
          ) : null}
        </button>
        {loaded ? <Subagents threadRef={threadRef} /> : null}
      </div>
    </li>
  );
}

const RING_LENGTH = 2 * Math.PI * 7;

/** How far the agent is through its own to-do list. Without a list it shows a dot. */
function ProgressRing({ step }: { readonly step: { number: number; count: number } | null }) {
  return (
    <svg aria-hidden viewBox="0 0 18 18" fill="none" className="mt-px size-4.5 stroke-2">
      <circle cx="9" cy="9" r="7" className="stroke-foreground/15" />
      {step ? (
        <circle
          cx="9"
          cy="9"
          r="7"
          transform="rotate(-90 9 9)"
          strokeLinecap="round"
          strokeDasharray={`${(RING_LENGTH * step.number) / step.count} ${RING_LENGTH}`}
          className="stroke-info transition-[stroke-dasharray] duration-300 motion-reduce:transition-none"
        />
      ) : (
        <circle cx="9" cy="9" r="3" strokeWidth="0" className="fill-info" />
      )}
    </svg>
  );
}

function Subagents({ threadRef }: { readonly threadRef: ScopedThreadRef }) {
  const gt = useGT();
  const listId = useId();
  const [isOpen, setOpen] = useState(false);
  const source = useAtomValue(environmentThreadDetails.subagentsSourceAtom(threadRef));
  const working = (source?.subagents ?? []).filter((subagent) =>
    isOrchestrationV2WorkActive(orchestrationV2SubagentDisplayStatus(subagent)),
  );
  const count = working.length;
  if (count === 0) return null;
  return (
    <>
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={listId}
        className={cn(
          "flex items-center gap-1.5 text-muted-foreground text-sm hover:text-foreground",
          FOCUS_RING,
        )}
        onClick={() => setOpen(!isOpen)}
      >
        <Chevron isOpen={isOpen} />
        {gt`${plural({ count }, { one: part`${{ count }} subagent working`, other: part`${{ count }} subagents working` })}`}
      </button>
      <ul id={listId} hidden={!isOpen} className="flex w-full flex-col gap-1 text-sm">
        {working.map((subagent) => (
          <li key={subagent.id} className="flex gap-2.5">
            <span className="max-w-[60%] shrink-0 truncate">
              {formatSubagentDisplayTitle(subagent.title ?? headline(subagent.prompt))}
            </span>
            <span className="min-w-0 truncate text-muted-foreground">
              {subagentCardPreview({ status: "running", progress: subagent.progress })}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

const Chevron = ({ isOpen }: { readonly isOpen: boolean }) => (
  <ChevronRightIcon
    aria-hidden
    className={cn(
      "size-3.5 transition-transform motion-reduce:transition-none",
      isOpen && "rotate-90",
    )}
  />
);

function EndedThreads(props: {
  readonly items: ReadonlyArray<WaitingThread>;
  readonly firstIndex: number;
}) {
  const { items } = props;
  const gt = useGT();
  const listId = useId();
  const [isOpen, setOpen] = useLocalStorage(ENDED_OPEN_STORAGE_KEY, true, Schema.Boolean);
  const [removed, setRemoved] = useState<ReadonlyArray<string>>([]);
  const undoRef = useRef<HTMLButtonElement>(null);
  const foldRef = useRef<HTMLButtonElement>(null);
  const count = items.length;
  const remove = (keys: ReadonlyArray<string>) => {
    // The button just used leaves the page, so its focus moves to the one that takes it back.
    flushSync(() => {
      removeFromHome(keys);
      setRemoved(keys);
    });
    undoRef.current?.focus();
  };
  if (count === 0 && removed.length === 0) return null;
  return (
    <section>
      <div className="flex min-h-8 items-center gap-3">
        <h2 className="min-w-0 flex-1 text-muted-foreground text-sm">
          {count > 0 ? (
            <button
              ref={foldRef}
              type="button"
              aria-expanded={isOpen}
              aria-controls={listId}
              className={cn(
                "flex items-center gap-1.5 text-start font-medium hover:text-foreground",
                FOCUS_RING,
              )}
              onClick={() => setOpen(!isOpen)}
            >
              <Chevron isOpen={isOpen} />
              {gt`${plural({ count }, { one: part`${{ count }} finished while you were away`, other: part`${{ count }} finished while you were away` })}`}
            </button>
          ) : (
            <T>Removed from Home</T>
          )}
        </h2>
        {removed.length > 0 ? (
          <Button
            ref={undoRef}
            size="sm"
            variant="ghost-muted"
            onClick={() => {
              flushSync(() => {
                restoreToHome(removed);
                setRemoved([]);
              });
              foldRef.current?.focus();
            }}
          >
            <T context="button, puts back the threads just removed from Home">Undo</T>
          </Button>
        ) : null}
        {count > 0 && isOpen ? (
          <Button
            size="sm"
            variant="ghost-muted"
            onClick={() => remove(items.map((item) => item.key))}
          >
            <T context="button, removes every finished thread from Home">Clear all</T>
          </Button>
        ) : null}
      </div>
      {count > 0 ? (
        <ul id={listId} hidden={!isOpen} className="pt-1">
          {isOpen
            ? items.map((item, index) => (
                <EndedRow
                  key={item.key}
                  item={item}
                  loaded={props.firstIndex + index < MAX_ROWS_WITH_TEXT}
                  onRemove={() => remove([item.key])}
                />
              ))
            : null}
        </ul>
      ) : null}
    </section>
  );
}

function EndedRow(props: {
  readonly item: WaitingThread;
  readonly loaded: boolean;
  readonly onRemove: () => void;
}) {
  const { thread, threadRef, kind, at } = props.item;
  const gt = useGT();
  const m = useMessages();
  const router = useRouter();
  const isFinished = kind === "finished";
  const reply = useAtomValue(props.loaded && isFinished ? lastReplyAtom(threadRef) : NOT_LOADED);
  const result = isFinished
    ? headline(reply ?? "")
    : kind === "failed"
      ? (thread.source.lastError ?? "")
      : "";
  return (
    <li className="group/ended relative grid grid-cols-[1.125rem_minmax(0,1fr)] gap-x-2.5 py-2.5">
      {isFinished ? (
        <CheckIcon aria-hidden className="mt-0.5 size-4.5 text-success-foreground" />
      ) : (
        <XIcon aria-hidden className="mt-0.5 size-4.5 text-destructive" />
      )}
      <button
        type="button"
        {...{ [HOME_THREAD_ATTRIBUTE]: "" }}
        className={cn("flex flex-col gap-0.5 text-start", ROW_WIDTH, FOCUS_RING)}
        onClick={() => openThread(router, threadRef)}
      >
        <span className="flex w-full items-baseline gap-4">
          <span className="wrap-anywhere line-clamp-2 min-w-0 flex-1 text-base leading-snug underline-offset-4 group-hover/ended:underline">
            {result || m(WAITING_LABEL[kind])}
          </span>
          <span className="shrink-0 text-muted-foreground text-sm transition-opacity group-focus-within/ended:opacity-0 group-hover/ended:opacity-0 pointer-coarse:me-9 pointer-coarse:opacity-100!">
            <RelativeTime timestamp={new Date(at).toISOString()} />
          </span>
        </span>
        <span className="max-w-full truncate text-muted-foreground text-sm">
          {result && !isFinished
            ? gt`${{ title: thread.title }} · ${{ status: m(WAITING_LABEL[kind]) }}`
            : thread.title}
        </span>
      </button>
      <div className="absolute end-0 top-1.5 opacity-0 transition-opacity group-focus-within/ended:opacity-100 group-hover/ended:opacity-100 pointer-coarse:opacity-100">
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={gt`Remove ${{ title: thread.title }} from Home`}
          onClick={props.onRemove}
        >
          <XIcon aria-hidden />
        </Button>
      </div>
    </li>
  );
}
