import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { AnyRouter } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { mSource, msg } from "gt-react";

import { isCommandPaletteOpen } from "../commandPaletteBus";
import { toastManager } from "../components/ui/toast";
import {
  getLocalStorageItem,
  setLocalStorageItem,
  useLocalStorage,
} from "../hooks/useLocalStorage";
import { resolveShortcutCommand } from "../keybindings";
import { resolveThreadOpenRoute } from "../lib/sideChatPane";
import { isTerminalFocused } from "../lib/terminalFocus";
import { projectEnvironment } from "../state/projects";
import { primaryServerKeybindingsAtom } from "../state/server";
import { environmentThreadShells } from "../state/threads";
import { vcsEnvironment } from "../state/vcs";
import { revealThreadPopout } from "../threadPopoutStore";
import { resolveThreadRouteTarget } from "../threadRoutes";
import { parseProgressNotes } from "./progressNotes";
import {
  type FollowedFolders,
  isUrgent,
  nextWaitingThread,
  parseDefaultFolders,
  waitingThreads,
} from "./updates.logic";

/** Folders followed from the start, fixed when the frontend is built. */
export const defaultFolders = parseDefaultFolders(import.meta.env.VITE_UPDATES_FOLDERS ?? "");

const FollowedFoldersSchema = Schema.Struct({
  since: Schema.Number,
  added: Schema.Record(Schema.String, Schema.String),
  hidden: Schema.Record(Schema.String, Schema.Number),
});
// Kept by the page: an installed server or desktop app can be older than this frontend and would
// drop settings it does not know.
const FOLLOWED_KEY = "t3code:updates-folders:v1";
const DISMISSED_KEY = "t3code:updates-dismissed:v1";
const DismissedSchema = Schema.Array(Schema.String);
const MAX_DISMISSED = 200;
const FIRST_FOLLOWED: FollowedFolders = { since: Number.MAX_SAFE_INTEGER, added: {}, hidden: {} };
const NONE_DISMISSED: ReadonlyArray<string> = [];

export const useFollowedFolders = () =>
  useLocalStorage<FollowedFolders, typeof FollowedFoldersSchema.Encoded>(
    FOLLOWED_KEY,
    FIRST_FOLLOWED,
    FollowedFoldersSchema,
  );

export function useDismissedNotes() {
  const [dismissed, setDismissed] = useLocalStorage<ReadonlyArray<string>, ReadonlyArray<string>>(
    DISMISSED_KEY,
    NONE_DISMISSED,
    DismissedSchema,
  );
  return {
    dismissed,
    dismiss: (key: string) =>
      setDismissed((keys) => [...keys.filter((other) => other !== key), key].slice(-MAX_DISMISSED)),
  };
}

const target = (environmentId: EnvironmentId, cwd: string) => ({
  file: { environmentId, input: { cwd, relativePath: "PROGRESS.md", allowMissing: true } },
  // The remote is left alone: this page should not make every followed repository fetch.
  status: { environmentId, input: { cwd, includeRemote: false } },
});

/** A folder's notes and working tree, read only while something shows them. */
const folderStateAtom = Atom.family((key: string) => {
  const [environmentId, cwd] = JSON.parse(key) as [EnvironmentId, string];
  const { file, status } = target(environmentId, cwd);
  return Atom.make((get) => {
    const read = get(projectEnvironment.readFile(file));
    const contents = AsyncResult.getOrElse(read, () => null);
    const git = AsyncResult.getOrElse(get(vcsEnvironment.status(status)), () => null);
    return {
      notes:
        contents === null || contents.exists === false
          ? null
          : parseProgressNotes(contents.contents),
      notesMissing: contents?.exists === false,
      notesFailed: AsyncResult.isFailure(read),
      branch: git?.isRepo ? git.refName : null,
      headSha: git?.headSha ?? null,
      changedFiles: git?.isRepo
        ? (git.workingTree.fileCount ?? git.workingTree.files.length) ||
          (git.hasWorkingTreeChanges ? 1 : 0)
        : 0,
    };
  }).pipe(Atom.withLabel(`web-updates-folder:${key}`));
});
export const updatesFolderAtom = (environmentId: EnvironmentId, cwd: string) =>
  folderStateAtom(JSON.stringify([environmentId, cwd]));

export function refreshNotes(
  registry: AtomRegistry.AtomRegistry,
  environmentId: EnvironmentId,
  cwd: string,
) {
  registry.refresh(projectEnvironment.readFile(target(environmentId, cwd).file));
}

/** How many threads are stopped until the user acts. */
export const urgentCountAtom = Atom.make(
  (get) =>
    waitingThreads(get(environmentThreadShells.navigationThreadShellsAtom), Date.now()).filter(
      (item) => isUrgent(item.kind),
    ).length,
).pipe(Atom.withLabel("web-updates-urgent-count"));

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
  try {
    if (getLocalStorageItem(FOLLOWED_KEY, FollowedFoldersSchema) === null) {
      const first = { ...FIRST_FOLLOWED, since: Date.now() };
      setLocalStorageItem(FOLLOWED_KEY, first, FollowedFoldersSchema);
    }
  } catch {
    // Without storage the page still shows the build's folders.
  }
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
