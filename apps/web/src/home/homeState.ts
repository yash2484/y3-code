import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { AnyRouter } from "@tanstack/react-router";
import * as Atom from "effect/reactivity/Atom";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import * as Schema from "effect/Schema";
import { mSource, msg } from "gt-react";

import { isCommandPaletteOpen } from "../commandPaletteBus";
import { toastManager } from "../components/ui/toast";
import {
  readLocalStorageValue,
  subscribeLocalStorageKey,
  writeLocalStorageValue,
} from "../hooks/useLocalStorage";
import { resolveShortcutCommand } from "../keybindings";
import { resolveThreadOpenRoute } from "../lib/sideChatPane";
import { isTerminalFocused } from "../lib/terminalFocus";
import { primaryServerKeybindingsAtom } from "../state/server";
import { environmentThreadShells } from "../state/threads";
import { revealThreadPopout } from "../threadPopoutStore";
import { resolveThreadRouteTarget } from "../threadRoutes";
import { homeThreads, isUrgent, nextWaitingThread, waitingThreads } from "./home.logic";

const REMOVED_STORAGE_KEY = "t3code:home-removed:v1";
const RemovedKeys = Schema.Array(Schema.String);
// Far more than Home ever lists, so an old entry is dropped only once its thread is long gone.
const MAX_REMOVED = 500;

/** Results the user took off Home. Each names one result, so a thread's next one shows again. */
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

const waitingAtom = Atom.make((get) => {
  const removed = get(removedAtom);
  return waitingThreads(get(environmentThreadShells.navigationThreadShellsAtom), Date.now()).filter(
    (item) => !removed.has(item.key),
  );
}).pipe(Atom.withLabel("web-home-waiting"));
export const homeThreadsAtom = Atom.make((get) =>
  homeThreads(
    get(environmentThreadShells.navigationThreadShellsAtom),
    get(waitingAtom),
    Date.now(),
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

export function openNextWaitingThread(registry: AtomRegistry.AtomRegistry, router: AnyRouter) {
  const route = resolveThreadRouteTarget(router.state.matches.at(-1)?.params ?? {});
  const openRef = route?.kind === "server" ? route.threadRef : null;
  const next = nextWaitingThread(
    registry.get(waitingAtom),
    openRef && scopedThreadKey(scopeThreadRef(openRef.environmentId, openRef.threadId)),
  );
  if (next !== null) return openThread(router, next.threadRef);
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

/** Marks a thread's button on Home, for the arrow keys. */
export const HOME_THREAD_ATTRIBUTE = "data-home-thread";

/** Moves focus to the next or previous thread on Home. False when the key is not Home's to take. */
function moveOnHome(step: 1 | -1): boolean {
  const buttons = [...document.querySelectorAll<HTMLElement>(`[${HOME_THREAD_ATTRIBUTE}]`)];
  const focused = document.activeElement;
  const page = buttons[0]?.closest("main");
  if (!page || (focused !== null && focused !== document.body && !page.contains(focused))) {
    return false;
  }
  const at = buttons.indexOf(focused as HTMLElement);
  const next = at === -1 ? buttons[0] : buttons[at + step];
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
      isCommandPaletteOpen()
    ) {
      return;
    }
    if (!event.ctrlKey) {
      if (event.shiftKey || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return;
      if (router.state.location.pathname !== "/home") return;
      if (moveOnHome(event.key === "ArrowDown" ? 1 : -1)) event.preventDefault();
      return;
    }
    const isHome = event.code === "KeyH" && !event.shiftKey;
    const isNext = event.code === "KeyU" && event.shiftKey;
    if (
      (!isHome && !isNext) ||
      isTerminalFocused() ||
      resolveShortcutCommand(event, registry.get(primaryServerKeybindingsAtom)) !== null
    ) {
      return;
    }
    event.preventDefault();
    if (event.repeat) return;
    if (isHome) void router.navigate({ to: "/home" });
    else openNextWaitingThread(registry, router);
  };
  window.addEventListener("keydown", onKeyDown);
  return () => window.removeEventListener("keydown", onKeyDown);
}
