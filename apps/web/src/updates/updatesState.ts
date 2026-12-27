import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { AnyRouter } from "@tanstack/react-router";
import * as Atom from "effect/reactivity/Atom";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { mSource, msg } from "gt-react";

import { isCommandPaletteOpen } from "../commandPaletteBus";
import { toastManager } from "../components/ui/toast";
import { resolveShortcutCommand } from "../keybindings";
import { resolveThreadOpenRoute } from "../lib/sideChatPane";
import { isTerminalFocused } from "../lib/terminalFocus";
import { primaryServerKeybindingsAtom } from "../state/server";
import { environmentThreadShells } from "../state/threads";
import { revealThreadPopout } from "../threadPopoutStore";
import { resolveThreadRouteTarget } from "../threadRoutes";
import { isUrgent, nextWaitingThread, waitingThreads } from "./updates.logic";

const waitingAtom = Atom.make((get) =>
  waitingThreads(get(environmentThreadShells.navigationThreadShellsAtom), Date.now()),
).pipe(Atom.withLabel("web-updates-waiting"));
export const waitingCountAtom = Atom.make((get) => get(waitingAtom).length).pipe(
  Atom.withLabel("web-updates-waiting-count"),
);
/** Whether an agent is stopped until the user acts, rather than only finished. */
export const hasUrgentAtom = Atom.make((get) =>
  get(waitingAtom).some((item) => isUrgent(item.kind)),
).pipe(Atom.withLabel("web-updates-urgent"));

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
    waitingThreads(registry.get(environmentThreadShells.navigationThreadShellsAtom), Date.now()),
    openRef && scopedThreadKey(scopeThreadRef(openRef.environmentId, openRef.threadId)),
  );
  if (next !== null) return openThread(router, next.threadRef);
  toastManager.add({
    id: "updates-nothing-waiting",
    title: mSource(msg("No other thread needs you")),
    timeout: 1_500,
  });
}

/**
 * Not a configurable command: the server owns the list of those, and an installed one would not
 * know it. A shortcut the user gave these keys comes first.
 */
export const NEXT_WAITING_SHORTCUT = "Ctrl+Shift+U";

export function startUpdates(registry: AtomRegistry.AtomRegistry, router: AnyRouter) {
  const onKeyDown = (event: KeyboardEvent) => {
    if (
      event.code !== "KeyU" ||
      !event.ctrlKey ||
      !event.shiftKey ||
      event.altKey ||
      event.metaKey ||
      event.isComposing ||
      isCommandPaletteOpen() ||
      isTerminalFocused() ||
      resolveShortcutCommand(event, registry.get(primaryServerKeybindingsAtom)) !== null
    ) {
      return;
    }
    event.preventDefault();
    if (!event.repeat) openNextWaitingThread(registry, router);
  };
  window.addEventListener("keydown", onKeyDown);
  return () => window.removeEventListener("keydown", onKeyDown);
}
