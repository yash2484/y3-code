import { useAtomValue } from "@effect/atom-react";
import { useRouter } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { part, plural, T, useGT, useMessages } from "gt-react";
import { CheckIcon, XIcon } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { RelativeTime } from "../components/RelativeTime";
import { Button } from "../components/ui/button";
import type { DraftId } from "../composerDraftStore";
import { type FaceMode, showsFace } from "../faces/faces.logic";
import { useFaceMode } from "../faces/faceSetting";
import { ThreadFace } from "../faces/ThreadFace";
import { useLocalStorage } from "../hooks/useLocalStorage";
import { cn } from "../lib/utils";
import { environmentThreadShells } from "../state/threads";
import { AgentRow } from "./AgentRow";
import { Chevron } from "./Chevron";
import { homeRows, type OpenRow, threadKeyOf, type WaitingThread } from "./home.logic";
import {
  FOCUS_RING,
  PANEL,
  ROW,
  ROW_HOVER,
  useResult,
  useSummaryRow,
  WAITING_LABEL,
} from "./homeParts";
import {
  focusThreadOnHome,
  HOME_THREAD_ATTRIBUTE,
  homeThreadsAtom,
  openThread as openChat,
  removeFromHome,
  restoreToHome,
  showHomeOn,
} from "./homeState";
import { HomeUsage } from "./HomeUsage";

const ENDED_OPEN_STORAGE_KEY = "t3code:home-finished-open:v1";
// Load the first summaries eagerly. Distant agents subscribe as they scroll into view.
const MAX_ROWS_WITH_TEXT = 20;

/** What runs, what finished and what is left to use, below the message box. */
export function HomePanels({ draftId }: { readonly draftId: DraftId }) {
  const home = useAtomValue(homeThreadsAtom);
  const [open, setOpen] = useState<OpenRow | null>(null);
  const openThread = useAtomValue(
    environmentThreadShells.navigationThreadShellsAtom,
    (threads) => threads.find((thread) => threadKeyOf(thread) === open?.key) ?? null,
  );
  const { active, ended } = homeRows(home, open, openThread);
  const { mode: faces } = useFaceMode();
  const gt = useGT();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tells the sidebar and the Home shortcut, which run outside this page, that Home is on screen
  useLayoutEffect(() => showHomeOn(draftId), [draftId]);
  const toggle = (key: string) => {
    const order = active.map((item) => threadKeyOf(item.thread));
    // A row that closes may leave this list for the finished ones, and its button with it.
    flushSync(() => setOpen(key === open?.key ? null : { key, order }));
    focusThreadOnHome(key);
  };
  return (
    <div data-home className="@container flex flex-col gap-3.5">
      {active.length > 0 ? (
        <ul aria-label={gt`Agents at work`} className={PANEL}>
          {active.map((item, index) => {
            const key = threadKeyOf(item.thread);
            const isOpen = key === open?.key;
            return (
              <AgentRow
                key={key}
                item={item}
                loaded={isOpen || index < MAX_ROWS_WITH_TEXT}
                isOpen={isOpen}
                faces={faces}
                onToggle={() => toggle(key)}
              />
            );
          })}
        </ul>
      ) : null}
      <div className="flex flex-col items-start gap-3.5 *:w-full @2xl:flex-row @2xl:*:min-w-0 @2xl:*:flex-1 @2xl:has-[>:nth-child(2)]:*:first:flex-[1.75]">
        <EndedThreads items={ended} firstIndex={active.length} faces={faces} />
        <HomeUsage />
      </div>
    </div>
  );
}

function EndedThreads(props: {
  readonly items: ReadonlyArray<WaitingThread>;
  readonly firstIndex: number;
  readonly faces: FaceMode;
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
                  faces={props.faces}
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
  readonly faces: FaceMode;
  readonly onRemove: () => void;
}) {
  const { thread, threadRef, kind, at } = props.item;
  const gt = useGT();
  const m = useMessages();
  const router = useRouter();
  const isFinished = kind === "finished";
  const mood = isFinished ? "done" : "failed";
  const hasFace = showsFace(props.faces, mood);
  const { row, loaded } = useSummaryRow(props.loaded);
  const result = useResult(thread, kind, loaded);
  return (
    <li ref={row} className={cn("group/ended relative", ROW, ROW_HOVER)}>
      <button
        type="button"
        {...{ [HOME_THREAD_ATTRIBUTE]: threadKeyOf(thread) }}
        className={cn(
          "grid w-full gap-x-2.5 px-4 py-2.5 text-start",
          hasFace ? "grid-cols-[22px_minmax(0,1fr)_auto]" : "grid-cols-[1rem_minmax(0,1fr)_auto]",
          FOCUS_RING,
        )}
        onClick={() => openChat(router, threadRef)}
      >
        {hasFace ? (
          <ThreadFace seed={thread.id} mood={mood} className="row-span-2 size-[22px] self-center" />
        ) : isFinished ? (
          <CheckIcon aria-hidden className="mt-0.5 size-4 text-success-foreground" />
        ) : (
          <XIcon aria-hidden className="mt-0.5 size-4 text-destructive" />
        )}
        <span className="wrap-anywhere line-clamp-2 text-sm">
          {result && isFinished ? <span className="sr-only">{m(WAITING_LABEL[kind])} </span> : null}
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
