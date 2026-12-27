import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import {
  inferProjectTitleFromPath,
  isScratchProject,
} from "@t3tools/client-runtime/state/projects";
import {
  hasUnseenCompletion,
  resolveThreadListStatus,
} from "@t3tools/client-runtime/state/thread-status";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { normalizeProjectPathForComparison } from "@t3tools/shared/path";

import {
  collectNeedsYouItems,
  isOpenThread,
  type NeedsYouKind,
} from "../needsYouCard/needsYouCard.logic";

export type WaitingKind = NeedsYouKind | "finished";

export interface WaitingThread {
  readonly key: string;
  readonly kind: WaitingKind;
  readonly threadRef: ScopedThreadRef;
  readonly thread: EnvironmentThreadShell;
  readonly at: number;
}

const RANK: Record<WaitingKind, number> = {
  approval: 0,
  question: 0,
  other: 0,
  failed: 1,
  limited: 1,
  finished: 2,
};
export const isUrgent = (kind: WaitingKind) => RANK[kind] < 2;

/** Threads that wait on the user: stopped agents first, then errors, then unread results. */
export function waitingThreads(
  threads: ReadonlyArray<EnvironmentThreadShell>,
  now: number,
): ReadonlyArray<WaitingThread> {
  const stopped = collectNeedsYouItems(threads, { since: 0, now });
  const stoppedKeys = new Set(stopped.map((item) => scopedThreadKey(item.threadRef)));
  const iso = new Date(now).toISOString();
  const finished = threads.flatMap((thread): WaitingThread[] => {
    const threadRef = scopeThreadRef(thread.environmentId, thread.id);
    const key = scopedThreadKey(threadRef);
    if (
      stoppedKeys.has(key) ||
      !isOpenThread(thread, iso) ||
      resolveThreadListStatus(thread) !== "ready" ||
      !hasUnseenCompletion(thread)
    ) {
      return [];
    }
    const at = Date.parse(thread.latestRun!.completedAt!);
    return [{ key: `${key}|finished`, kind: "finished", threadRef, thread, at }];
  });
  return [...stopped, ...finished].toSorted(
    (left, right) => RANK[left.kind] - RANK[right.kind] || left.at - right.at,
  );
}

/** The next waiting thread after the open one, going round to the first. */
export function nextWaitingThread(
  waiting: ReadonlyArray<WaitingThread>,
  openThreadKey: string | null,
): WaitingThread | null {
  const open = waiting.findIndex((item) => scopedThreadKey(item.threadRef) === openThreadKey);
  const next = waiting[(open + 1) % waiting.length];
  return next === undefined || waiting.indexOf(next) === open ? null : next;
}

/** Folders the user follows on this device, by normalized path. Times are epoch milliseconds. */
export interface FollowedFolders {
  /** When the page was first opened; a project worked in since then follows itself. */
  readonly since: number;
  readonly added: Readonly<Record<string, string>>;
  readonly hidden: Readonly<Record<string, number>>;
}

export interface UpdatesFolder {
  readonly path: string;
  readonly title: string;
  /** The project whose folder this is, or the one around it. */
  readonly project: EnvironmentProject | null;
  readonly ownProject: boolean;
}

export const folderKey = (path: string) => normalizeProjectPathForComparison(path);

/** Reads `C:\dev\shop=Shop;C:\dev\blog`, the folders a build follows from the start. */
export function parseDefaultFolders(value: string): ReadonlyArray<{
  readonly path: string;
  readonly title: string | null;
}> {
  return value.split(";").flatMap((entry) => {
    const [path = "", title = ""] = entry.split("=").map((part) => part.trim());
    return path === "" ? [] : [{ path, title: title || null }];
  });
}

const lastAsked = (thread: EnvironmentThreadShell) =>
  Date.parse(thread.latestUserAuthoredMessageAt ?? thread.latestUserMessageAt ?? "") || 0;

export function resolveFolders(input: {
  readonly defaults: ReturnType<typeof parseDefaultFolders>;
  readonly followed: FollowedFolders;
  readonly projects: ReadonlyArray<EnvironmentProject>;
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly scratchRoot: string | null;
}): {
  readonly shown: ReadonlyArray<UpdatesFolder>;
  readonly others: ReadonlyArray<UpdatesFolder>;
} {
  const { followed, threads } = input;
  const projects = input.projects.filter(
    (project) => !isScratchProject(project, input.scratchRoot),
  );
  const folders = new Map<string, UpdatesFolder>();
  const add = (path: string, title: string | null) => {
    const key = folderKey(path);
    if (folders.has(key)) return;
    const own = projects.find((project) => folderKey(project.workspaceRoot) === key);
    const around = projects
      .filter((project) => {
        const root = folderKey(project.workspaceRoot);
        return key.startsWith(root) && /^[\\/]/.test(key.slice(root.length));
      })
      .toSorted((left, right) => right.workspaceRoot.length - left.workspaceRoot.length)[0];
    folders.set(key, {
      path,
      title: title ?? own?.title ?? inferProjectTitleFromPath(path),
      project: own ?? around ?? null,
      ownProject: own !== undefined,
    });
  };
  for (const { path, title } of input.defaults) add(path, title);
  for (const path of Object.values(followed.added)) add(path, null);
  const chosen = new Set(folders.keys());
  for (const project of projects) {
    // A folder of repositories is not a project to follow; the repositories in it are.
    if ((project.trackedFolders?.length ?? 0) === 0) add(project.workspaceRoot, null);
    for (const folder of project.trackedFolders ?? []) add(folder.path, null);
  }
  const shown: UpdatesFolder[] = [];
  const others: UpdatesFolder[] = [];
  for (const [key, folder] of folders) {
    const hiddenAt = followed.hidden[key];
    const workedIn =
      folder.ownProject &&
      threads.some(
        (thread) => belongsTo(thread, folder) && lastAsked(thread) > (hiddenAt ?? followed.since),
      );
    (workedIn || (chosen.has(key) && hiddenAt === undefined) ? shown : others).push(folder);
  }
  return {
    shown,
    others: others.toSorted((left, right) => left.title.localeCompare(right.title)),
  };
}

/** Whether a thread works in the folder: in its own project, or in a checkout inside it. */
export function belongsTo(thread: EnvironmentThreadShell, folder: UpdatesFolder): boolean {
  if (thread.environmentId !== folder.project?.environmentId) return false;
  if (folder.ownProject && thread.projectId === folder.project.id) return true;
  if (thread.worktreePath === null) return false;
  const root = folderKey(folder.path);
  const at = folderKey(thread.worktreePath);
  return at === root || (at.startsWith(root) && /^[\\/]/.test(at.slice(root.length)));
}

const WORKING = new Set(["working", "waiting", "preparing"]);

/** The folder's open threads, newest first, and which of them are at work. */
export function folderThreads(
  threads: ReadonlyArray<EnvironmentThreadShell>,
  folder: UpdatesFolder,
) {
  const own = threads
    .filter(
      (thread) =>
        belongsTo(thread, folder) && thread.archivedAt === null && thread.lineage.sideChat !== true,
    )
    .toSorted((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  return {
    latest: own[0] ?? null,
    running: own.filter((thread) => WORKING.has(resolveThreadListStatus(thread))),
  };
}
