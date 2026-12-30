import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { isIndefiniteSnooze } from "@t3tools/client-runtime/state/thread-settled";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { AnyRouter } from "@tanstack/react-router";
import * as Atom from "effect/reactivity/Atom";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import * as Schema from "effect/Schema";
import { mSource, msg } from "gt-react";

import { isCommandPaletteOpen } from "../commandPaletteBus";
import { hasPendingKeys } from "../components/chat/pendingKeys";
import { countPreparingComposerImages } from "../components/chat/preparingComposerImages";
import { toastManager } from "../components/ui/toast";
import {
  readLocalStorageValue,
  subscribeLocalStorageKey,
  writeLocalStorageValue,
} from "../hooks/useLocalStorage";
import {
  type DraftId,
  composerDraftHasUserContent,
  useComposerDraftStore,
} from "../composerDraftStore";
import { shortcutConflictKey } from "../keybindings";
import { resolveThreadOpenRoute } from "../lib/sideChatPane";
import { isTerminalFocused } from "../lib/terminalFocus";
import { isModelPickerOpen } from "../modelPickerVisibility";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { blockConfirmationShortcut } from "../shortcuts/dispatcher";
import { readThreadShell } from "../state/entities";
import { primaryServerKeybindingsAtom } from "../state/server";
import { environmentThreadShells } from "../state/threads";
import { revealThreadPopout } from "../threadPopoutStore";
import { resolveThreadRouteTarget } from "../threadRoutes";
import { isInSplit } from "../threadSplitStore";
import {
  readRemovals,
  homeThreads,
  isUrgent,
  nextWaitingThread,
  type WaitingThread,
  waitingThreads,
} from "./home.logic";

const REMOVED_STORAGE_KEY = "t3code:home-removed:v1";
const RemovedKeys = Schema.Array(Schema.String);
// Far more than Home ever lists, so an old entry is dropped only once its thread is long gone.
const MAX_REMOVED = 500;

/** Results the user took off Home. Each names one run, so what the thread ends with next shows. */
const removedAtom = Atom.make((get) => {
  const read = () =>
    new Set(readLocalStorageValue(REMOVED_STORAGE_KEY, [] as ReadonlyArray<string>, RemovedKeys));
  get.addFinalizer(subscribeLocalStorageKey(REMOVED_STORAGE_KEY, () => get.setSelf(read())));
  return read();
}).pipe(Atom.keepAlive, Atom.withLabel("web-home-removed"));

const updateRemoved = (update: (keys: ReadonlyArray<string>) => ReadonlyArray<string>) =>
  writeLocalStorageValue(REMOVED_STORAGE_KEY, update, [], RemovedKeys, { keepRejected: true });
export const removeFromHome = (keys: ReadonlyArray<string>) =>
  updateRemoved((removed) => [...removed, ...keys].slice(-MAX_REMOVED));
export const restoreToHome = (keys: ReadonlyArray<string>) =>
  updateRemoved((removed) => removed.filter((key) => !keys.includes(key)));

const MAX_WAIT_MS = 60_000;

/** The time the lists below use. It moves on when a snoozed thread wakes, with no thread changing. */
const nowAtom = Atom.make((get) => {
  const now = Date.now();
  const wakes = get(environmentThreadShells.navigationThreadShellsAtom).flatMap(
    ({ snoozedUntil }) => {
      const wake = Date.parse(snoozedUntil ?? "");
      return wake > now && !isIndefiniteSnooze(snoozedUntil!) ? [wake] : [];
    },
  );
  if (wakes.length > 0) {
    // Looked at again at least once a minute, since a timer stands still while the computer sleeps.
    const timer = setTimeout(
      () => get.refreshSelf(),
      Math.min(Math.min(...wakes) - now + 1, MAX_WAIT_MS),
    );
    get.addFinalizer(() => clearTimeout(timer));
  }
  return now;
}).pipe(Atom.withLabel("web-home-now"));

const waitingAtom = Atom.make((get) => {
  const removed = get(removedAtom);
  return waitingThreads(
    get(environmentThreadShells.navigationThreadShellsAtom),
    get(nowAtom),
  ).filter((item) => !removed.has(item.key));
}).pipe(Atom.withLabel("web-home-waiting"));
export const homeThreadsAtom = Atom.make((get) =>
  homeThreads(
    get(environmentThreadShells.navigationThreadShellsAtom),
    get(waitingAtom),
    get(nowAtom),
  ),
).pipe(Atom.withLabel("web-home-threads"));
export const waitingCountAtom = Atom.make((get) => get(waitingAtom).length).pipe(
  Atom.withLabel("web-home-waiting-count"),
);
/** Whether an agent is stopped until the user acts, rather than only finished. */
export const hasUrgentAtom = Atom.make((get) =>
  get(waitingAtom).some((item) => isUrgent(item.kind)),
).pipe(Atom.withLabel("web-home-urgent"));

export function openThread(router: AnyRouter, threadRef: ScopedThreadRef) {
  if (revealThreadPopout(threadRef)) return;
  void router.navigate({
    to: "/$environmentId/$threadId",
    params: resolveThreadOpenRoute(threadRef, null, false),
  });
}

const openDraftId = (router: AnyRouter) => {
  const route = resolveThreadRouteTarget(router.state.matches.at(-1)?.params ?? {});
  return route?.kind === "draft" ? route.draftId : null;
};

// The new thread Home last showed, so text left in its message box is there on the way back.
let lastDraftId: DraftId | null = null;

/** The draft whose page shows Home. A draft's page does not while its worktree is set up. */
export const shownHomeDraftAtom = Atom.make<DraftId | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("web-home-shown-draft"),
);

/** Reports Home as shown on a draft's page, until the returned function runs. */
export function showHomeOn(draftId: DraftId) {
  lastDraftId = draftId;
  appAtomRegistry.set(shownHomeDraftAtom, draftId);
  return () =>
    appAtomRegistry.update(shownHomeDraftAtom, (shown) => (shown === draftId ? null : shown));
}

const hasUnsentContent = (draftId: DraftId) =>
  composerDraftHasUserContent(useComposerDraftStore.getState().getComposerDraft(draftId)) ||
  countPreparingComposerImages(draftId) > 0 ||
  hasPendingKeys(draftId);

/** Home is the page of a new thread, so one that is open already stays. */
export function openHome(router: AnyRouter) {
  const openId = openDraftId(router);
  if (openId !== null && openId === appAtomRegistry.get(shownHomeDraftAtom)) return;
  const draft =
    lastDraftId === null ? null : useComposerDraftStore.getState().getDraftSession(lastDraftId);
  if (
    lastDraftId !== null &&
    lastDraftId !== openId &&
    draft !== null &&
    draft.promotedTo == null &&
    readThreadShell(draft) === null &&
    !isInSplit(scopeThreadRef(draft.environmentId, draft.threadId)) &&
    hasUnsentContent(lastDraftId)
  ) {
    void router.navigate({ to: "/draft/$draftId", params: { draftId: lastDraftId } });
  } else {
    void router.navigate({ to: "/" });
  }
}

// Opening a result takes it off the list, so its place there is kept to go on from.
let lastOpened: WaitingThread | null = null;

export function openNextWaitingThread(registry: AtomRegistry.AtomRegistry, router: AnyRouter) {
  const route = resolveThreadRouteTarget(router.state.matches.at(-1)?.params ?? {});
  const openKey = route?.kind === "server" ? scopedThreadKey(route.threadRef) : null;
  const next = nextWaitingThread(registry.get(waitingAtom), openKey, lastOpened);
  if (next !== null) {
    lastOpened = next;
    return openThread(router, next.threadRef);
  }
  toastManager.add({
    id: "home-nothing-waiting",
    title: mSource(msg("No other thread needs you")),
    timeout: 1_500,
  });
}

/**
 * Not configurable commands: the server owns the list of those, and an installed one would not
 * know them. A shortcut the user gave these keys comes first.
 */
export const HOME_SHORTCUT = "Ctrl+H";
export const NEXT_WAITING_SHORTCUT = "Ctrl+Shift+U";

const plain = { modKey: false, metaKey: false, altKey: false, shiftKey: false, ctrlKey: true };
const HOME_KEYS = shortcutConflictKey({ ...plain, key: "h" });
const NEXT_KEYS = shortcutConflictKey({ ...plain, key: "u", shiftKey: true });

/** Marks the sidebar row that leads to Home, which keeps focus after a click. */
export const HOME_ROW_ATTRIBUTE = "data-home-row";
/** Marks a thread's button on Home with the thread's key, for the arrow keys. */
export const HOME_THREAD_ATTRIBUTE = "data-home-thread";
const threadButtons = () => [
  ...document.querySelectorAll<HTMLElement>(`[${HOME_THREAD_ATTRIBUTE}]`),
];

/** Focuses a thread's row on Home, or the first row once that thread has none. */
export function focusThreadOnHome(key: string) {
  const buttons = threadButtons();
  const own = buttons.find((button) => button.getAttribute(HOME_THREAD_ATTRIBUTE) === key);
  (own ?? buttons[0])?.focus();
}

/**
 * Moves focus to the next or previous thread on Home, or from the first one back to the message
 * box. False when the key is not Home's to take.
 */
function moveOnHome(step: 1 | -1): boolean {
  const buttons = threadButtons();
  const page = buttons[0]?.closest('[data-chat-composer-overlay="true"]');
  const focused = document.activeElement;
  if (!page) return false;
  const messageBox = page.querySelector<HTMLElement>('[contenteditable="true"]');
  const isInList = focused !== null && buttons[0]!.closest("[data-home]")!.contains(focused);
  if (!isInList) {
    const isFree =
      focused === null || focused === document.body || focused.hasAttribute(HOME_ROW_ATTRIBUTE);
    // In the message box the arrows move the caret, unless there is no text to move it in.
    const isInEmptyBox = focused !== null && focused === messageBox && !focused.textContent?.trim();
    if (step === -1 || !(isFree || isInEmptyBox)) return false;
    buttons[0]!.focus();
    return true;
  }
  // In a reply box the arrows move the caret, and in a long text they scroll.
  if (!focused.matches("button, a")) return false;
  const follows = (button: HTMLElement) =>
    focused.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING;
  const precedes = (button: HTMLElement) =>
    focused.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_PRECEDING;
  const next = step === 1 ? buttons.find(follows) : (buttons.findLast(precedes) ?? messageBox);
  next?.focus();
  return true;
}

export function startHome(registry: AtomRegistry.AtomRegistry, router: AnyRouter) {
  const onKeyDown = (event: KeyboardEvent) => {
    if (
      event.defaultPrevented ||
      event.altKey ||
      event.metaKey ||
      event.isComposing ||
      isCommandPaletteOpen() ||
      isModelPickerOpen()
    ) {
      return;
    }
    if (!event.ctrlKey) {
      if (event.shiftKey || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return;
      if (moveOnHome(event.key === "ArrowDown" ? 1 : -1)) event.preventDefault();
      return;
    }
    const isHome = event.code === "KeyH" && !event.shiftKey;
    const isNext = event.code === "KeyU" && event.shiftKey;
    if (
      (!isHome && !isNext) ||
      isTerminalFocused() ||
      registry
        .get(primaryServerKeybindingsAtom)
        .some((rule) => shortcutConflictKey(rule.shortcut) === (isHome ? HOME_KEYS : NEXT_KEYS)) ||
      blockConfirmationShortcut(event)
    ) {
      return;
    }
    event.preventDefault();
    if (event.repeat) return;
    if (isHome) openHome(router);
    else openNextWaitingThread(registry, router);
  };
  window.addEventListener("keydown", onKeyDown);
  const forget = registry.subscribe(
    environmentThreadShells.navigationThreadShellsAtom,
    (threads) => {
      const removed = registry.get(removedAtom);
      if (removed.size === 0) return;
      const read = readRemovals([...removed], threads);
      if (read.length > 0) restoreToHome(read);
    },
    { immediate: true },
  );
  return () => {
    window.removeEventListener("keydown", onKeyDown);
    forget();
  };
}
