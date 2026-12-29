import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import * as Atom from "effect/reactivity/Atom";
import { msg } from "gt-react";
import { useEffect, useRef, useState } from "react";

import { lastReplyAtom } from "../needsYouCard/lastReply";
import { plainReply } from "../needsYouCard/needsYouCard.logic";
import { headline, type WaitingKind } from "./home.logic";

export const WAITING_LABEL: Record<WaitingKind, string> = {
  approval: msg("Needs approval"),
  question: msg("Has a question"),
  other: msg("Needs you"),
  failed: msg("Stopped with an error"),
  limited: msg("Stopped until your usage limit resets"),
  finished: msg("Finished"),
};

export const NOT_LOADED = Atom.make(null);

export const refOf = (thread: EnvironmentThreadShell) =>
  scopeThreadRef(thread.environmentId, thread.id);

export const FOCUS_RING =
  "cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";
export const PANEL =
  "overflow-hidden rounded-2xl border border-foreground/10 bg-background/85 glass-backdrop";
export const ROW = "border-foreground/8 not-first:border-t";
export const ROW_HOVER = "hover:bg-foreground/4";

export function useSummaryRow(eager: boolean) {
  const row = useRef<HTMLLIElement>(null);
  const [visible, setVisible] = useState(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- track DOM visibility to subscribe only while a distant row is on screen
  useEffect(() => {
    if (eager || !row.current) return;
    const observer = new IntersectionObserver((entries) => {
      setVisible(entries.some((entry) => entry.isIntersecting));
    });
    observer.observe(row.current);
    return () => observer.disconnect();
  }, [eager]);
  return { row, loaded: eager || visible };
}

/** What a finished agent answered, or why one failed. "" when there is nothing to say. */
export function useResult(
  thread: EnvironmentThreadShell,
  ended: WaitingKind | "stopped" | undefined,
  loaded: boolean,
): string {
  const reply = useAtomValue(
    loaded && ended === "finished" ? lastReplyAtom(refOf(thread)) : NOT_LOADED,
  );
  if (ended === "finished") return headline(reply ?? "");
  return ended === "failed" ? plainReply(thread.source.lastError ?? "") : "";
}
