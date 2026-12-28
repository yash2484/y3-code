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
import { useRouter } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import * as Atom from "effect/reactivity/Atom";
import { msg, part, plural, T, useGT, useMessages } from "gt-react";
import { CheckIcon, ChevronRightIcon, FolderCodeIcon, XIcon } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { AgentElapsed } from "../components/chat/AgentElapsed";
import { ProjectFavicon } from "../components/ProjectFavicon";
import { RelativeTime } from "../components/RelativeTime";
import { Button } from "../components/ui/button";
import type { DraftId } from "../composerDraftStore";
import { useLocalStorage } from "../hooks/useLocalStorage";
import { cn } from "../lib/utils";
import { lastReplyAtom } from "../needsYouCard/lastReply";
import { plainReply } from "../needsYouCard/needsYouCard.logic";
import { useProjects } from "../state/entities";
import { environmentThreadDetails } from "../state/threads";
import {
  type ActiveThread,
  currentRunId,
  headline,
  isDisconnected,
  startedAt,
  type WaitingKind,
  type WaitingThread,
} from "./home.logic";
import { HomeUsage } from "./HomeUsage";
import {
  HOME_THREAD_ATTRIBUTE,
  homeThreadsAtom,
  openThread,
  rememberHomeDraft,
  removeFromHome,
  restoreToHome,
} from "./homeState";
import { progressNoteAtom } from "./progressNote";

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
const FOCUS_RING =
  "cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";
const PANEL =
  "overflow-hidden rounded-2xl border border-foreground/10 bg-background/85 glass-backdrop";
const ROW = "border-foreground/8 not-first:border-t hover:bg-foreground/4";

/** What runs, what finished and what is left to use, below the message box. */
export function HomePanels({ draftId }: { readonly draftId: DraftId }) {
  const { active, ended } = useAtomValue(homeThreadsAtom);
  const gt = useGT();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tells the Home shortcut, which runs outside React, which draft was on screen
  useEffect(() => rememberHomeDraft(draftId), [draftId]);
  return (
    <div data-home className="@container flex flex-col gap-3.5">
      {active.length > 0 ? (
        <ul aria-label={gt`Agents at work`} className={PANEL}>
          {active.map((item, index) => (
            <ActiveRow
              key={scopedThreadKey(refOf(item.thread))}
              item={item}
              loaded={index < MAX_ROWS_WITH_TEXT}
            />
          ))}
        </ul>
      ) : null}
      <div className="flex flex-col items-start gap-3.5 *:w-full @2xl:flex-row @2xl:*:min-w-0 @2xl:*:flex-1 @2xl:has-[>:nth-child(2)]:*:first:flex-[1.75]">
        <EndedThreads items={ended} firstIndex={active.length} />
        <HomeUsage />
      </div>
    </div>
  );
}

function ActiveRow({ item, loaded }: { readonly item: ActiveThread; readonly loaded: boolean }) {
  const { thread, waiting } = item;
  const gt = useGT();
  const m = useMessages();
  const router = useRouter();
  const threadRef = refOf(thread);
  const runId = currentRunId(thread);
  const note = useAtomValue(
    loaded && runId !== null ? progressNoteAtom(threadRef, runId) : NOT_LOADED,
  );
  const requests = useAtomValue(
    loaded && (waiting?.kind === "approval" || waiting?.kind === "question")
      ? environmentThreadDetails.pendingRequestsAtom(threadRef)
      : NOT_LOADED,
  );
  const project = useProjects().find(
    (candidate) =>
      candidate.environmentId === thread.environmentId && candidate.id === thread.projectId,
  );
  const ask =
    requests?.approvals[0]?.detail ?? requests?.userInputs[0]?.questions[0]?.question ?? null;
  const since = waiting ? new Date(waiting.at).toISOString() : startedAt(thread);
  return (
    <li className={ROW}>
      <button
        type="button"
        {...{ [HOME_THREAD_ATTRIBUTE]: "" }}
        className={cn(
          "grid w-full grid-cols-[1.25rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 rounded-[inherit] px-4 py-3.5 text-start",
          FOCUS_RING,
        )}
        onClick={() => openThread(router, threadRef)}
      >
        {project ? (
          <ProjectFavicon project={project} className="size-5" />
        ) : (
          <FolderCodeIcon aria-hidden className="size-5 text-muted-foreground" />
        )}
        <span className="truncate text-muted-foreground text-sm">{thread.title}</span>
        <span className="text-muted-foreground text-sm tabular-nums">
          {since ? (
            <AgentElapsed
              compact
              agent={{ status: "running", startedAt: since, completedAt: null }}
            />
          ) : null}
        </span>
        {loaded ? (
          <span
            className={cn(
              "wrap-anywhere col-start-2 -col-end-1 line-clamp-2 min-h-lh max-w-prose text-pretty text-base leading-snug",
              note === "" && "text-muted-foreground",
            )}
          >
            {note === "" ? <T>Getting started</T> : note}
          </span>
        ) : null}
        {waiting ? (
          <span className="wrap-anywhere col-start-2 -col-end-1 line-clamp-2 text-sm text-warning-foreground">
            {ask
              ? gt`${{ status: m(WAITING_LABEL[waiting.kind]) }}: ${{ ask }}`
              : m(WAITING_LABEL[waiting.kind])}
          </span>
        ) : isDisconnected(thread) ? (
          <span className="col-start-2 -col-end-1 text-muted-foreground text-sm">
            <T>Not connected, so this may be out of date</T>
          </span>
        ) : null}
      </button>
      {loaded ? <Subagents threadRef={threadRef} /> : null}
    </li>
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
    <div className="-mt-1.5 flex flex-col items-start pe-4 ps-10.5 pb-3">
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={listId}
        className={cn(
          "flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-muted-foreground text-sm hover:text-foreground",
          FOCUS_RING,
        )}
        onClick={() => setOpen(!isOpen)}
      >
        <Chevron isOpen={isOpen} />
        {gt`${plural({ count }, { one: part`${{ count }} subagent working`, other: part`${{ count }} subagents working` })}`}
      </button>
      <ul id={listId} hidden={!isOpen} className="flex w-full flex-col gap-1 px-1.5 pt-1 text-sm">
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
    </div>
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
    <section className={PANEL}>
      <div className="flex min-h-11 items-center gap-1 px-2.5">
        <h2 className="min-w-0 flex-1 px-1.5 font-medium text-sm">
          {count > 0 ? (
            <button
              ref={foldRef}
              type="button"
              aria-expanded={isOpen}
              aria-controls={listId}
              className={cn(
                "-mx-1.5 flex items-center gap-1.5 rounded-md px-1.5 py-1 text-start",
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
        <ul id={listId} hidden={!isOpen} className="border-foreground/8 border-t">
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
      ? plainReply(thread.source.lastError ?? "")
      : "";
  return (
    <li className={cn("group/ended relative", ROW)}>
      <button
        type="button"
        {...{ [HOME_THREAD_ATTRIBUTE]: "" }}
        className={cn(
          "grid w-full grid-cols-[1rem_minmax(0,1fr)_auto] gap-x-2.5 px-4 py-2.5 text-start",
          FOCUS_RING,
        )}
        onClick={() => openThread(router, threadRef)}
      >
        {isFinished ? (
          <CheckIcon aria-hidden className="mt-0.5 size-4 text-success-foreground" />
        ) : (
          <XIcon aria-hidden className="mt-0.5 size-4 text-destructive" />
        )}
        <span className="wrap-anywhere line-clamp-2 text-sm">
          {result || m(WAITING_LABEL[kind])}
        </span>
        <span className="text-muted-foreground text-sm transition-opacity group-focus-within/ended:opacity-0 group-hover/ended:opacity-0 pointer-coarse:me-8 pointer-coarse:opacity-100!">
          <RelativeTime timestamp={new Date(at).toISOString()} />
        </span>
        <span className="col-start-2 truncate text-muted-foreground text-sm">
          {result && !isFinished
            ? gt`${{ title: thread.title }} · ${{ status: m(WAITING_LABEL[kind]) }}`
            : thread.title}
        </span>
      </button>
      <div className="absolute end-2.5 top-1.5 opacity-0 transition-opacity group-focus-within/ended:opacity-100 group-hover/ended:opacity-100 pointer-coarse:opacity-100">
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
