import {
  parseScopedThreadKey,
  scopedThreadKey,
  scopeProjectRef,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import { useAtomValue } from "@effect/atom-react";
import { threadKey } from "@t3tools/client-runtime/state/entities";
import {
  moveSplitLine,
  splitCapacity,
  splitLayout,
  splitLineParts,
  splitLinesFor,
  splitNeighbour,
  type SplitAxis,
  type SplitLines,
  type SplitPane,
} from "../../threadSplit";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { Maximize2Icon, Minimize2Icon, PanelBottomIcon, PanelRightIcon, XIcon } from "lucide-react";
import {
  use,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from "react";

import { observeResize } from "../../lib/observeResize";
import { cn } from "../../lib/utils";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import {
  readThreadShell,
  useHiddenThreadKeys,
  useProject,
  useQuietThreadShell,
} from "../../state/entities";
import { environmentUnreachableAtom } from "../../state/presentation";
import { useEnvironmentShellStatus } from "../../state/shell";
import { type DraftId, useComposerDraftStore } from "../../composerDraftStore";
import { openSplitThread } from "../../splitThreadRoute";
import { textDirection } from "../../textDirection";
import { isThreadRouteSnapshotAuthoritative } from "../../threadRoutes";
import {
  applySplitDrop,
  closeSplit,
  renameInSplit,
  setSplitLines,
  setZoomed,
  showSplitOf,
  splitCapacityAtom,
  swapInSplit,
  useIsZoomed,
  useSplitDrop,
  useSplitLines,
  useThreadSplit,
  type SplitDrop,
} from "../../threadSplitStore";
import { Button } from "../ui/button";
import { SplitThreadFace } from "../sidebar/SplitThreadFace";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { HiddenThreadContext } from "./backgroundThread";
import { EmbeddedThread } from "./EmbeddedThread";
import { SplitPaneHandover } from "./SplitPaneHandover";
import { startSplitPaneDrag } from "./splitPaneDrag";
import { splitShortcutLabel, useSplitShortcuts, type SplitShortcut } from "./splitShortcuts";
import { THREAD_SPLIT_DROP_EVENT } from "./threadContextDrag";
import { useActivateSplitPane } from "./useSplitPaneActions";

// Only the open thread's chat measures the space the sidebar, right panel and terminal leave.
function observeSplitSize(grid: HTMLDivElement) {
  const stop = observeResize(grid, ([entry]) => {
    if (!entry) return;
    const { width, height } = entry.contentRect;
    const capacity = splitCapacity(width, height);
    const current = appAtomRegistry.get(splitCapacityAtom);
    if (current.columns !== capacity.columns || current.rows !== capacity.rows) {
      appAtomRegistry.set(splitCapacityAtom, capacity);
    }
  });
  return () => {
    stop();
    appAtomRegistry.set(splitCapacityAtom, splitCapacity(0, 0));
  };
}

const MIN_PANE = { column: 280, row: 180 };
/** How near, in percent, a dragged line jumps back in line with the rest of it. */
const SNAP = 1.5;

const lineAt = (axis: SplitAxis, index: number) =>
  `clamp(min(${MIN_PANE[axis]}px, 50%), var(--split-${axis}-${index}), max(100% - ${MIN_PANE[axis]}px, 50%))`;

const extent = (axis: SplitAxis, index: number, start: number, span: number) => {
  const line = lineAt(axis, index);
  return {
    offset: start === 0 ? "0%" : line,
    size: span === 2 ? "100%" : start === 0 ? line : `calc(100% - ${line})`,
  };
};

const lineVariables = ({ column, row }: SplitLines) =>
  ({
    "--split-column-0": `${column[0]}%`,
    "--split-column-1": `${column[1]}%`,
    "--split-row-0": `${row[0]}%`,
    "--split-row-1": `${row[1]}%`,
  }) as CSSProperties;

// Both parts of a line a pane spans are equal, so either one places it.
const paneStyle = ({ column, row, columnSpan, rowSpan }: SplitPane): CSSProperties => {
  const x = extent("column", row, column, columnSpan);
  const y = extent("row", column, row, rowSpan);
  return { left: x.offset, width: x.size, top: y.offset, height: y.size };
};

// Lets the chat drop what a short pane has no room for, as it does in a short window.
const PANE_CONTAINER: CSSProperties = { containerName: "split-pane", containerType: "size" };

// Something is nearly always fading or shining while several agents write, and each animation
// redraws the window at the display's full rate. Only the active pane animates.
const STILL =
  "[&_.chat-markdown>*]:transition-none! [&_.chat-markdown-shiki]:transition-none! [&_.chat-markdown-mermaid]:transition-none! [&_.live-activity-focus]:hidden!";

const COMPOSER = '[data-workspace-area="composer"] [contenteditable="true"]';

const CONTROL =
  'a, button, input, textarea, select, label, summary, audio, video, iframe, [contenteditable="true"], [aria-expanded], [role="button"], [role="link"], [role="separator"], [role^="menuitem"], [role="checkbox"], [role="switch"], [role="tab"], [role="option"]';

// Making a pane active builds its chat again, which would undo what a control or a selection did.
function isPlainClick(event: MouseEvent<HTMLElement>) {
  const { target, currentTarget } = event;
  return (
    !event.defaultPrevented &&
    target instanceof Element &&
    // A menu opened from the pane is outside it, though React passes its clicks on.
    currentTarget.contains(target) &&
    target.closest(CONTROL) === null &&
    (window.getSelection()?.isCollapsed ?? true)
  );
}

const paneBorder = ({ column, row }: SplitPane) =>
  cn("border-border", column > 0 && "border-l", row > 0 && "border-t");

export function SplitThreadPanes({
  main,
  draftId,
  children,
}: {
  main: ScopedThreadRef | null;
  /** Set while the open thread is a draft. */
  draftId: DraftId | null;
  children: ReactNode;
}) {
  const navigate = useNavigate();
  const gridRef = useRef<HTMLDivElement | null>(null);
  const pressRef = useRef<{ left: number; top: number } | null>(null);
  const titleId = useId();
  const split = useThreadSplit();
  const savedLines = useSplitLines();
  const layout = main ? splitLayout(split, main) : null;
  const mainKey = main ? scopedThreadKey(main) : null;
  const panes = layout?.panes ?? [];
  const mainPane = panes.find((pane) => scopedThreadKey(pane.ref) === mainKey);
  const isSplit = panes.length > 1;
  const isZoomed = useIsZoomed() && (layout?.peers.length ?? 0) > 0;
  const lines = splitLinesFor(panes, savedLines);
  const open = (ref: ScopedThreadRef) => void openSplitThread(navigate, ref);
  const handleDrop = useEffectEvent((drop: SplitDrop) => {
    applySplitDrop(drop);
    if (drop.opens) open(drop.opens);
  });
  const enabled = mainKey !== null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes the grid element to its size and to thread drops from the sidebar's document-level drag
  useEffect(() => {
    const grid = gridRef.current;
    if (!enabled || !grid) return;
    const onDrop = (event: Event) => handleDrop((event as CustomEvent<SplitDrop>).detail);
    const stop = observeSplitSize(grid);
    grid.addEventListener(THREAD_SPLIT_DROP_EVENT, onDrop);
    return () => {
      stop();
      grid.removeEventListener(THREAD_SPLIT_DROP_EVENT, onDrop);
    };
  }, [enabled]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tells the sidebar, which is outside this tree, which thread's split is on screen
  useEffect(() => {
    const shown = mainKey === null ? null : parseScopedThreadKey(mainKey);
    return shown ? showSplitOf(shown) : undefined;
  }, [mainKey]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to the draft store, which drops a project's empty draft when another one takes its place
  useEffect(
    () =>
      useComposerDraftStore.subscribe((state, previous) => {
        if (state.draftThreadsByThreadKey === previous.draftThreadsByThreadKey) return;
        for (const [id, draft] of Object.entries(previous.draftThreadsByThreadKey)) {
          if (state.draftThreadsByThreadKey[id] !== undefined || draft.promotedTo != null) continue;
          const ref = scopeThreadRef(draft.environmentId, draft.threadId);
          if (scopedThreadKey(ref) !== mainKey && readThreadShell(ref) === null) closeSplit(ref);
        }
      }),
    [mainKey],
  );
  const shownDraft = useRef<{ id: DraftId; key: string } | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- carries the pane over in the split store when the draft shown here moves machine or becomes a thread; the draft store changes its ref on its own
  useLayoutEffect(() => {
    const previous = shownDraft.current;
    shownDraft.current =
      draftId !== null && mainKey !== null ? { id: draftId, key: mainKey } : null;
    if (previous === null || mainKey === null || previous.key === mainKey) return;
    const sent = useComposerDraftStore.getState().getPromotedDraftRedirect(previous.id);
    const isSameChat =
      previous.id === draftId || (sent !== null && scopedThreadKey(sent) === mainKey);
    const from = parseScopedThreadKey(previous.key);
    const to = parseScopedThreadKey(mainKey);
    if (isSameChat && from && to) renameInSplit(from, to);
  }, [draftId, mainKey]);
  const closeMain = () => {
    const next = layout?.peers[0];
    if (!main || !next) return;
    closeSplit(main);
    open(next);
  };
  const paneElement = (ref: ScopedThreadRef) =>
    gridRef.current?.querySelector<HTMLElement>(
      `[data-split-pane="${CSS.escape(scopedThreadKey(ref))}"]`,
    );
  const focusPane = (ref: ScopedThreadRef) =>
    paneElement(ref)?.querySelector<HTMLElement>(`${COMPOSER}, [data-split-draft]`)?.focus();
  const runShortcut = (shortcut: SplitShortcut) => {
    if (!main) return;
    const focusedKey =
      document.activeElement?.closest<HTMLElement>("[data-split-pane]")?.dataset.splitPane;
    const current = panes.find((pane) => scopedThreadKey(pane.ref) === focusedKey)?.ref ?? main;
    const isMain = scopedThreadKey(current) === mainKey;
    if (shortcut.kind === "zoom") {
      if (!isMain) open(current);
      setZoomed(!isZoomed);
    } else if (shortcut.kind === "close") {
      if (isMain) return closeMain();
      focusPane(main);
      closeSplit(current);
    } else {
      const neighbour = splitNeighbour(panes, current, shortcut.direction);
      if (!neighbour) return;
      if (shortcut.kind === "focus") focusPane(neighbour.ref);
      else swapInSplit(main, current, neighbour.ref);
    }
  };
  useSplitShortcuts(!use(HiddenThreadContext) && (isSplit || isZoomed), runShortcut);
  // In a fixed order, so trading places moves no element: a moved one loses its focus and scroll.
  const idlePanes = panes
    .filter((pane) => pane !== mainPane)
    .sort((a, b) => scopedThreadKey(a.ref).localeCompare(scopedThreadKey(b.ref)));
  return (
    <div
      ref={gridRef}
      data-thread-split-main={mainKey ?? undefined}
      className="relative flex min-h-0 min-w-0 flex-1"
      style={main ? lineVariables(lines) : undefined}
      onMouseDownCapture={(event) => {
        pressRef.current = { left: event.clientX, top: event.clientY };
      }}
      onMouseUpCapture={() => {
        pressRef.current = null;
      }}
    >
      {/* The same elements with and without a split, so opening one never remounts this chat. */}
      <div
        data-split-pane={mainKey ?? undefined}
        role={isSplit ? "region" : undefined}
        aria-labelledby={isSplit ? titleId : undefined}
        className={cn(
          "flex min-h-0 min-w-0 flex-col overflow-hidden",
          mainPane ? "absolute" : "relative flex-1",
          mainPane && paneBorder(mainPane),
        )}
        style={mainPane ? { ...paneStyle(mainPane), ...(isSplit && PANE_CONTAINER) } : undefined}
      >
        {main && (isSplit || isZoomed) ? (
          <SplitPaneHeader threadRef={main} titleId={titleId} active onClose={closeMain} />
        ) : null}
        {children}
        {isSplit ? <SplitPaneOutline /> : null}
      </div>
      {isSplit
        ? idlePanes.map((pane) => <SplitThread key={scopedThreadKey(pane.ref)} pane={pane} />)
        : null}
      {(["column", "row"] as const).flatMap((axis) =>
        splitLineParts(panes, lines, axis).map((part) => (
          <SplitDivider
            key={`${axis}-${part[0]}`}
            axis={axis}
            part={part}
            lines={lines}
            gridRef={gridRef}
          />
        )),
      )}
      {main ? <SplitDropPreview /> : null}
      <SplitPaneHandover activeKey={mainKey} gridRef={gridRef} pressRef={pressRef} />
    </div>
  );
}

function SplitThread({ pane }: { pane: SplitPane }) {
  const { ref } = pane;
  const { title, unavailable, isDraft } = usePaneThread(ref);
  const activate = useActivateSplitPane(ref);
  return (
    <section
      data-side-chat-pane
      data-split-idle
      data-split-pane={scopedThreadKey(ref)}
      aria-label={title}
      className={cn(
        "absolute flex min-h-0 min-w-0 flex-col overflow-hidden",
        STILL,
        paneBorder(pane),
      )}
      style={paneStyle(pane)}
      onFocus={(event) => {
        if (event.target.closest(COMPOSER)) activate();
      }}
      onClick={(event) => {
        if (!unavailable && isPlainClick(event)) activate();
      }}
    >
      <SplitPaneHeader threadRef={ref} onClose={() => closeSplit(ref)} />
      {unavailable ? null : isDraft ? (
        <SplitDraft threadRef={ref} />
      ) : (
        <EmbeddedThread threadRef={ref} />
      )}
    </section>
  );
}

/** Drags one part of the line between panes. Holding Shift moves the whole line. */
function SplitDivider({
  axis,
  part,
  lines,
  gridRef,
}: {
  axis: SplitAxis;
  part: readonly number[];
  lines: SplitLines;
  gridRef: RefObject<HTMLDivElement | null>;
}) {
  const gt = useGT();
  const isColumn = axis === "column";
  const [index = 0] = part;
  const share = lines[axis][index === 0 ? 0 : 1];
  const other = part.length === 1 ? lines[axis][index === 0 ? 1 : 0] : null;
  const along = extent(isColumn ? "row" : "column", 0, index, part.length);
  const boxOf = () => {
    const box = gridRef.current?.getBoundingClientRect();
    return isColumn
      ? { start: box?.left ?? 0, size: box?.width ?? 0 }
      : { start: box?.top ?? 0, size: box?.height ?? 0 };
  };
  const limit = (next: number) => {
    const { size } = boxOf();
    const least = size > 0 ? Math.min(50, (MIN_PANE[axis] / size) * 100) : 50;
    return Math.min(100 - least, Math.max(least, next));
  };
  const movedBy = (event: { clientX: number; clientY: number; shiftKey: boolean }) => {
    const { start, size } = boxOf();
    if (size === 0) return lines;
    const next = limit((((isColumn ? event.clientX : event.clientY) - start) / size) * 100);
    if (event.shiftKey) return moveSplitLine(lines, axis, [0, 1], next);
    const isNear = other !== null && Math.abs(next - other) < SNAP;
    return moveSplitLine(lines, axis, part, isNear ? other : next);
  };
  // Chats lay out again on every step, so a drag moves only the CSS variables until it ends.
  const preview = (next: SplitLines) => {
    for (const [name, value] of Object.entries(lineVariables(next))) {
      gridRef.current?.style.setProperty(name, String(value));
    }
  };
  const commit = (next: SplitLines) => {
    preview(next);
    setSplitLines(next);
  };
  return (
    <div
      role="separator"
      tabIndex={0}
      data-split-divider={axis}
      data-split-divider-part={part.join("")}
      aria-label={gt`Resize panes`}
      aria-orientation={isColumn ? "vertical" : "horizontal"}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(share)}
      className={cn(
        "absolute z-30 touch-none outline-none after:absolute after:bg-transparent hover:after:bg-primary/50 focus-visible:after:bg-primary active:after:bg-primary",
        isColumn
          ? "-ml-1 w-2 cursor-col-resize after:inset-y-0 after:left-[3px] after:w-0.5"
          : "-mt-1 h-2 cursor-row-resize after:inset-x-0 after:top-[3px] after:h-0.5",
      )}
      style={
        isColumn
          ? { left: lineAt(axis, index), top: along.offset, height: along.size }
          : { top: lineAt(axis, index), left: along.offset, width: along.size }
      }
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.focus({ preventScroll: true });
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) preview(movedBy(event));
      }}
      onPointerUp={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) commit(movedBy(event));
      }}
      onPointerCancel={() => preview(lines)}
      onDoubleClick={() => commit(moveSplitLine(lines, axis, part, 50))}
      onKeyDown={(event) => {
        const [less, more] = isColumn ? ["ArrowLeft", "ArrowRight"] : ["ArrowUp", "ArrowDown"];
        const step = event.key === less ? -2 : event.key === more ? 2 : 0;
        if (step === 0) return;
        event.preventDefault();
        event.stopPropagation();
        commit(moveSplitLine(lines, axis, event.shiftKey ? [0, 1] : part, limit(share + step)));
      }}
    />
  );
}

/** Marks the area the dragged thread will take. */
function SplitDropPreview() {
  const gt = useGT();
  const drop = useSplitDrop();
  const savedLines = useSplitLines();
  if (drop === null) return null;
  const label = {
    open: gt`Open in split view`,
    replace: gt`Replace this thread`,
    move: gt`Move here`,
    swap: gt`Swap places`,
  }[drop.kind];
  return (
    <div
      role="status"
      data-split-drop={drop.kind}
      className="pointer-events-none absolute z-40 flex p-2"
      style={{ ...lineVariables(splitLinesFor(drop.panes, savedLines)), ...paneStyle(drop.pane) }}
    >
      <div className="flex flex-1 items-center justify-center rounded-2xl border-2 border-dashed border-primary/60 bg-primary/10">
        <span className="rounded-full border border-primary/25 bg-background/95 px-4 py-2 text-sm font-medium shadow-lg">
          {label}
        </span>
      </div>
    </div>
  );
}

/** Outlines the active pane: the header, thread details, terminal and right panel are its own. */
function SplitPaneOutline() {
  return (
    <div
      aria-hidden
      data-split-pane-outline
      className="pointer-events-none absolute inset-0 z-20 ring-2 ring-primary ring-inset"
    />
  );
}

/** A thread the server does not have yet: writing it needs the full chat of the active pane. */
function SplitDraft({ threadRef }: { threadRef: ScopedThreadRef }) {
  const gt = useGT();
  const activate = useActivateSplitPane(threadRef);
  const isSending = useComposerDraftStore(
    (store) => store.getDraftSessionByRef(threadRef)?.promotedTo != null,
  );
  const prompt = useComposerDraftStore((store) => {
    const draftId = store.getDraftIdByRef(threadRef);
    return draftId === null ? "" : (store.getComposerDraft(draftId)?.prompt ?? "").trim();
  });
  if (isSending) {
    return (
      <p role="status" className="m-auto p-6 text-sm text-muted-foreground">
        {gt`Sending your message…`}
      </p>
    );
  }
  return (
    <button
      type="button"
      data-split-draft
      onClick={() => activate()}
      className="flex min-h-0 flex-1 cursor-pointer flex-col items-center justify-center gap-2 p-6 text-center text-sm outline-none hover:bg-accent/40"
    >
      {prompt ? (
        <span className="line-clamp-4 max-w-prose text-foreground" dir={textDirection(prompt)}>
          {prompt}
        </span>
      ) : null}
      <span className="text-muted-foreground">{gt`Click to write this thread`}</span>
    </button>
  );
}

function usePaneThread(threadRef: ScopedThreadRef) {
  const gt = useGT();
  const shell = useQuietThreadShell(threadRef);
  const draft = useComposerDraftStore((store) => store.getDraftSessionByRef(threadRef));
  const hidden = useHiddenThreadKeys().has(threadKey(threadRef));
  // A dropped connection keeps the pane, which shows what it has and catches up.
  const unreachable = useAtomValue(environmentUnreachableAtom(threadRef.environmentId));
  const isListLoaded = isThreadRouteSnapshotAuthoritative(
    useEnvironmentShellStatus(threadRef.environmentId),
  );
  const isDraft = shell === null && draft !== null;
  const projectId = shell?.projectId ?? draft?.projectId;
  const project = useProject(
    projectId === undefined ? null : scopeProjectRef(threadRef.environmentId, projectId),
  );
  const unavailable =
    hidden || unreachable || shell?.archivedAt != null || shell?.deletedAt != null;
  const missingTitle = isListLoaded ? gt`Thread unavailable` : gt`Loading the thread…`;
  return {
    unavailable,
    isDraft,
    projectTitle: unavailable ? null : (project?.title ?? null),
    title: unavailable
      ? gt`Thread unavailable`
      : shell
        ? shell.title || gt`Untitled thread`
        : isDraft
          ? gt`New thread`
          : missingTitle,
  };
}

/** Names a pane's thread. The active pane's terminal and panel controls are in the chat header. */
export function SplitPaneHeader({
  threadRef,
  titleId,
  active = false,
  onActivate,
  onClose,
}: {
  threadRef: ScopedThreadRef;
  titleId?: string;
  active?: boolean;
  onActivate?: () => void;
  onClose: () => void;
}) {
  const gt = useGT();
  const activate = useActivateSplitPane(threadRef);
  const { title, projectTitle, unavailable, isDraft } = usePaneThread(threadRef);
  const isZoomed = useIsZoomed() && active;
  const name = (
    <>
      {unavailable ? null : <SplitThreadFace threadRef={threadRef} />}
      {projectTitle ? (
        <span className="max-w-2/5 shrink-0 truncate opacity-70" dir={textDirection(projectTitle)}>
          {projectTitle}
        </span>
      ) : null}
      <span
        id={titleId}
        className={cn("truncate", active ? "font-semibold" : "font-medium")}
        dir={textDirection(title)}
      >
        {title}
      </span>
    </>
  );
  const inPicker = onActivate !== undefined;
  const toggleZoom = () => {
    if (!active) activate();
    setZoomed(!isZoomed);
  };
  const zoomLabel = isZoomed ? gt`Back to split view` : gt`Zoom pane`;
  const nameClass = cn(
    "flex h-full min-w-0 flex-1 items-center gap-2 text-left text-xs",
    !inPicker && "cursor-grab touch-none select-none",
  );
  const startDrag = inPicker
    ? undefined
    : (event: { nativeEvent: PointerEvent }) =>
        startSplitPaneDrag(event.nativeEvent, threadRef, title);
  return (
    <div
      data-split-pane-header={active ? "active" : "idle"}
      // The first click of the two can make the pane active, which replaces the pressed element.
      onClick={(event) => {
        const isControl =
          event.target instanceof Element && event.target.closest("[data-split-control]") !== null;
        if (event.detail === 2 && !inPicker && !unavailable && !isControl) toggleZoom();
      }}
      className={cn(
        "flex h-8 shrink-0 items-center gap-1 border-b pr-1.5 pl-3",
        active ? "border-primary/40 bg-primary/15" : "border-border/60 text-muted-foreground",
      )}
    >
      {active || unavailable ? (
        <div className={nameClass} onPointerDown={startDrag}>
          {name}
        </div>
      ) : (
        <button
          type="button"
          className={cn(nameClass, "hover:text-foreground")}
          onPointerDown={startDrag}
          onClick={() => {
            onActivate?.();
            activate();
          }}
        >
          {name}
        </button>
      )}
      {active || unavailable || isDraft ? null : (
        <span data-split-control className="flex items-center gap-1">
          <SharedTooltipTrigger
            label={gt`Open terminal`}
            side="bottom"
            render={
              <Button
                variant="ghost-muted"
                size="icon-xs"
                aria-label={gt`Open terminal`}
                onClick={() => {
                  onActivate?.();
                  activate({ kind: "surface", surface: "terminal" });
                }}
              >
                <PanelBottomIcon />
              </Button>
            }
          />
          <SharedTooltipTrigger
            label={gt`Open right panel`}
            side="bottom"
            render={
              <Button
                variant="ghost-muted"
                size="icon-xs"
                aria-label={gt`Open right panel`}
                onClick={() => {
                  onActivate?.();
                  activate({ kind: "surface", surface: "panel" });
                }}
              >
                <PanelRightIcon />
              </Button>
            }
          />
        </span>
      )}
      <span data-split-control className="flex items-center gap-1">
        {inPicker || unavailable ? null : (
          <SharedTooltipTrigger
            label={`${zoomLabel} (${splitShortcutLabel("zoom")})`}
            side="bottom"
            render={
              <Button
                variant="ghost-muted"
                size="icon-xs"
                aria-label={zoomLabel}
                onClick={toggleZoom}
              >
                {isZoomed ? <Minimize2Icon /> : <Maximize2Icon />}
              </Button>
            }
          />
        )}
        <SharedTooltipTrigger
          label={`${gt`Close`} (${splitShortcutLabel("close")})`}
          side="bottom"
          render={
            <Button variant="ghost-muted" size="icon-xs" aria-label={gt`Close`} onClick={onClose}>
              <XIcon />
            </Button>
          }
        />
      </span>
    </div>
  );
}
