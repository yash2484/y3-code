import { parseScopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { type RefObject, useEffect, useEffectEvent, useSyncExternalStore } from "react";

import { resolveSplitDrop, showSplitDrop } from "../../threadSplitStore";
import type { ThreadContextDropRef } from "./threadContextDrop.logic";

export const THREAD_CONTEXT_DROP_EVENT = "t3-thread-context-drop";
export const THREAD_SPLIT_DROP_EVENT = "t3-thread-split-drop";

export function useThreadContextDrop(
  targetRef: RefObject<EventTarget | null>,
  environmentId: EnvironmentId,
  targetKey: string,
  onDrop: (refs: ReadonlyArray<ThreadContextDropRef>, isActive: () => boolean) => void,
) {
  const handleDrop = useEffectEvent(onDrop);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes the target element to thread-context drop events and marks old drops inactive
  useEffect(() => {
    const target = targetRef.current;
    if (!target) return;
    let active = true;
    const listener = (event: Event) =>
      handleDrop((event as CustomEvent<ReadonlyArray<ThreadContextDropRef>>).detail, () => active);
    target.addEventListener(THREAD_CONTEXT_DROP_EVENT, listener);
    return () => {
      active = false;
      target.removeEventListener(THREAD_CONTEXT_DROP_EVENT, listener);
    };
  }, [
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- A new environment or target ends the previous listener, so isActive reports false to drops still in flight for it.
    environmentId,
    targetKey,
    targetRef,
  ]);
}

const DROP_TARGET_ATTRIBUTE = "data-thread-context-drop";
const DROP_OVER_ATTRIBUTE = "data-thread-context-over";

export interface ThreadContextDragGhost {
  readonly x: number;
  readonly y: number;
  readonly title: string;
  readonly count: number;
}

let ghost: ThreadContextDragGhost | null = null;
const listeners = new Set<() => void>();

function setGhost(next: ThreadContextDragGhost | null) {
  if (ghost === next) return;
  ghost = next;
  for (const listener of listeners) listener();
}

export function useThreadContextDragGhost(): ThreadContextDragGhost | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => ghost,
    () => null,
  );
}

let overTarget: HTMLElement | null = null;

function findDropTarget(point: { x: number; y: number }, threads: readonly ThreadContextDropRef[]) {
  // The composer inside a pane still accepts context, including multi-selection.
  const [top, below] = document.elementsFromPoint(point.x, point.y);
  const element = top?.closest("[data-split-divider]") ? below : top;
  const target = element?.closest<HTMLElement>(
    threads[0]?.movesPane ? "[data-split-pane]" : `[${DROP_TARGET_ATTRIBUTE}], [data-split-pane]`,
  );
  if (!target) return null;
  const paneKey = target.dataset.splitPane;
  if (!paneKey) return { target, split: null };
  const grid = target.closest<HTMLElement>("[data-thread-split-main]");
  const main = parseScopedThreadKey(grid?.dataset.threadSplitMain ?? "");
  const pane = parseScopedThreadKey(paneKey);
  const [other] = threads;
  if (!grid || !main || !pane || !other || threads.length !== 1) return null;
  const box = target.getBoundingClientRect();
  const split = resolveSplitDrop(
    main,
    scopeThreadRef(other.environmentId, other.threadId),
    pane,
    { x: (point.x - box.left) / box.width, y: (point.y - box.top) / box.height },
    other.splitEligible,
  );
  return split && { target: grid, split };
}

export function moveThreadContextDrag(
  point: { x: number; y: number },
  label: { title: string; count: number },
  threads: readonly ThreadContextDropRef[] = [],
) {
  const drop = findDropTarget(point, threads);
  const target = drop && !drop.split ? drop.target : null;
  if (target !== overTarget) {
    overTarget?.removeAttribute(DROP_OVER_ATTRIBUTE);
    target?.setAttribute(DROP_OVER_ATTRIBUTE, "true");
    overTarget = target;
  }
  showSplitDrop(drop?.split ?? null);
  setGhost({ x: point.x, y: point.y, ...label });
}

export function endThreadContextDrag() {
  overTarget?.removeAttribute(DROP_OVER_ATTRIBUTE);
  overTarget = null;
  showSplitDrop(null);
  setGhost(null);
}

export function dropThreadContext(
  point: { x: number; y: number },
  threads: ReadonlyArray<ThreadContextDropRef>,
): boolean {
  const drop = findDropTarget(point, threads);
  if (!drop || threads.length === 0) return false;
  if (drop.split) {
    drop.target.dispatchEvent(new CustomEvent(THREAD_SPLIT_DROP_EVENT, { detail: drop.split }));
  } else {
    drop.target.dispatchEvent(new CustomEvent(THREAD_CONTEXT_DROP_EVENT, { detail: threads }));
  }
  return true;
}

export function threadContextDropTargetProps() {
  return { [DROP_TARGET_ATTRIBUTE]: "true" } as const;
}
