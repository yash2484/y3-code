import type { SplitEdge } from "../../threadSplit";
import { isMacPlatform } from "@t3tools/shared/keybindings";
import { useEffect, useEffectEvent } from "react";

import { isCommandPaletteOpen } from "../../commandPaletteBus";
import { resolveShortcutCommand } from "../../keybindings";
import { isTerminalFocused } from "../../lib/terminalFocus";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { OPEN_LAYER_EXCEPT_THREAD_DETAILS } from "./useChatShortcuts";

export type SplitShortcut =
  | { readonly kind: "focus"; readonly direction: SplitEdge }
  | { readonly kind: "move"; readonly direction: SplitEdge }
  | { readonly kind: "close" }
  | { readonly kind: "zoom" };

const ARROWS: Partial<Record<string, SplitEdge>> = {
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "top",
  ArrowDown: "bottom",
};

const isMac = () => isMacPlatform(navigator.platform);

// Read from the physical key: with Option held, macOS reports the character it would type.
function splitShortcutOf(event: KeyboardEvent): SplitShortcut | null {
  const mod = isMac() ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  if (!mod) return null;
  const direction = ARROWS[event.code];
  if (event.altKey && direction) return { kind: event.shiftKey ? "move" : "focus", direction };
  if (event.shiftKey) return null;
  if (event.altKey && event.code === "KeyZ") return { kind: "zoom" };
  if (!event.altKey && event.code === "Backslash") return { kind: "close" };
  return null;
}

export function splitShortcutLabel(kind: "close" | "zoom") {
  if (isMac()) return kind === "zoom" ? "⌥⌘Z" : "⌘\\";
  return kind === "zoom" ? "Ctrl+Alt+Z" : "Ctrl+\\";
}

/** The split's own shortcuts. A key the user bound to something else in Settings keeps that. */
export function useSplitShortcuts(enabled: boolean, onShortcut: (shortcut: SplitShortcut) => void) {
  const handle = useEffectEvent(onShortcut);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to window key presses while a split is on screen
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const shortcut = splitShortcutOf(event);
      if (!shortcut || event.defaultPrevented || event.isComposing) return;
      if (isCommandPaletteOpen(window)) return;
      if (document.querySelector(OPEN_LAYER_EXCEPT_THREAD_DETAILS)) return;
      // Ctrl+\ stops a program in a terminal.
      if (shortcut.kind === "close" && isTerminalFocused()) return;
      if (event.target instanceof Element && event.target.closest("[data-keybinding-capture]")) {
        return;
      }
      if (resolveShortcutCommand(event, appAtomRegistry.get(primaryServerKeybindingsAtom))) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat) handle(shortcut);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [enabled]);
}
