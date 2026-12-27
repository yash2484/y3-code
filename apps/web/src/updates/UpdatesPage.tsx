import { RegistryContext, useAtomValue } from "@effect/atom-react";
import {
  scopedThreadKey,
  scopeProjectRef,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useRouter } from "@tanstack/react-router";
import * as Atom from "effect/reactivity/Atom";
import { msg, part, plural, T, useGT, useMessages } from "gt-react";
import { EyeOffIcon, PlusIcon, XIcon } from "lucide-react";
import { type ReactNode, use, useId } from "react";

import { RelativeTime } from "../components/RelativeTime";
import { Button } from "../components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../components/ui/menu";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { SidebarInset } from "../components/ui/sidebar";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "../components/WorkspaceBreadcrumb";
import { WorkspacePageContainer } from "../components/WorkspacePageContainer";
import { WorkspacePageHeader } from "../components/WorkspacePageHeader";
import { isElectron } from "../env";
import { useNewThreadHandler } from "../hooks/useHandleNewThread";
import { useLiveRefresh } from "../hooks/useLiveRefresh";
import { useNowMinute } from "../hooks/useNowMinute";
import { useScratchProject } from "../hooks/useScratchProject";
import { cn } from "../lib/utils";
import { workspaceAreaProps } from "../lib/workspaceFocus";
import { lastWords } from "../needsYouCard/needsYouCard.logic";
import { primaryEnvironmentIdAtom } from "../state/primaryEnvironment";
import { environmentProjects } from "../state/projects";
import { environmentThreadShells } from "../state/threads";
import {
  belongsTo,
  folderKey,
  folderThreads,
  isUrgent,
  resolveFolders,
  type UpdatesFolder,
  type WaitingKind,
  type WaitingThread,
  waitingThreads,
} from "./updates.logic";
import {
  defaultFolders,
  NEXT_WAITING_SHORTCUT,
  openThread,
  refreshNotes,
  updatesFolderAtom,
  useDismissedNotes,
  useFollowedFolders,
} from "./updatesState";

const WAITING_LABEL: Record<WaitingKind, string> = {
  approval: msg("Needs approval"),
  question: msg("Has a question"),
  other: msg("Needs you"),
  failed: msg("Stopped with an error"),
  limited: msg("Usage limit reached"),
  finished: msg("Finished, not read yet"),
};

/** Every shown folder's notes and Git state together, so the order can depend on all of them. */
const folderStatesAtom = Atom.family((key: string) => {
  const folders = JSON.parse(key) as ReadonlyArray<readonly [EnvironmentId, string]>;
  return Atom.make((get) => folders.map(([id, cwd]) => get(updatesFolderAtom(id, cwd)))).pipe(
    Atom.withLabel("web-updates-folders"),
  );
});

export function UpdatesPage() {
  const gt = useGT();
  const registry = use(RegistryContext);
  const environmentId = useAtomValue(primaryEnvironmentIdAtom);
  const now = Date.parse(useNowMinute());
  const threads = useAtomValue(environmentThreadShells.navigationThreadShellsAtom);
  const allProjects = useAtomValue(environmentProjects.projectsAtom);
  const { scratchWorkspaceRootFor } = useScratchProject();
  const [followed, setFollowed] = useFollowedFolders();
  const { dismissed, dismiss } = useDismissedNotes();

  const { shown, others } = resolveFolders({
    defaults: defaultFolders,
    followed,
    projects: allProjects.filter((project) => project.environmentId === environmentId),
    threads,
    scratchRoot: environmentId && (scratchWorkspaceRootFor(environmentId) ?? null),
  });
  const states = useAtomValue(
    folderStatesAtom(
      JSON.stringify(
        environmentId === null ? [] : shown.map((folder) => [environmentId, folder.path]),
      ),
    ),
  );
  useLiveRefresh(
    environmentId === null
      ? null
      : () => {
          for (const folder of shown) refreshNotes(registry, environmentId, folder.path);
        },
    { key: "updates-notes" },
  );

  const waiting = waitingThreads(threads, now);
  const placed = new Set<string>();
  const sections = shown
    .map((folder, index) => {
      const state = states[index] ?? null;
      const { latest, running } = folderThreads(threads, folder);
      const own = waiting.filter((item) => !placed.has(item.key) && belongsTo(item.thread, folder));
      for (const item of own) placed.add(item.key);
      const id = folderKey(folder.path);
      const askKey = `ask|${id}|${state?.notes?.waiting}`;
      const ask = state?.notes?.waiting && !dismissed.includes(askKey) ? state.notes.waiting : null;
      const changesKey = `changes|${id}|${state?.branch}|${state?.headSha}`;
      const idleChanges =
        state !== null &&
        state.changedFiles > 0 &&
        running.length === 0 &&
        !dismissed.includes(changesKey);
      const rank = own.some((item) => isUrgent(item.kind))
        ? 0
        : own.length > 0
          ? 1
          : ask !== null
            ? 2
            : idleChanges
              ? 3
              : 4;
      return {
        folder,
        state,
        latest,
        running,
        own,
        id,
        askKey,
        ask,
        changesKey,
        idleChanges,
        rank,
      };
    })
    .toSorted(
      (left, right) =>
        left.rank - right.rank ||
        (right.latest?.updatedAt ?? "").localeCompare(left.latest?.updatedAt ?? ""),
    );
  const elsewhere = waiting.filter((item) => !placed.has(item.key));
  const needsCount = waiting.length + sections.filter((section) => section.ask !== null).length;

  const follow = (folder: UpdatesFolder) =>
    setFollowed((current) => {
      const key = folderKey(folder.path);
      const { [key]: _, ...hidden } = current.hidden;
      return { ...current, hidden, added: { ...current.added, [key]: folder.path } };
    });
  const hide = (key: string) =>
    setFollowed((current) => ({
      ...current,
      hidden: { ...current.hidden, [key]: Date.now() },
    }));

  return (
    <SidebarInset
      {...workspaceAreaProps("updates", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <WorkspacePageHeader electron={isElectron} className="relative bg-background">
        <WorkspaceBreadcrumb ariaLabel={gt`Updates breadcrumb`}>
          <WorkspaceBreadcrumbItem current>
            <h1 className="whitespace-nowrap">
              <T context="page title, what needs the user in each project">Updates</T>
            </h1>
          </WorkspaceBreadcrumbItem>
        </WorkspaceBreadcrumb>
        <p className="min-w-0 truncate text-muted-foreground text-sm">
          {needsCount === 0
            ? gt`Nothing needs you`
            : gt`${plural({ count: needsCount }, { one: part`${{ count: needsCount }} thing needs you`, other: part`${{ count: needsCount }} things need you` })}`}
        </p>
        <div className="flex-1" />
        <div className="[-webkit-app-region:no-drag]" data-workspace-titlebar-controls>
          <Menu>
            <MenuTrigger
              render={<Button size="sm" variant="ghost" disabled={others.length === 0} />}
            >
              <PlusIcon />
              <span className="max-sm:sr-only">
                <T>Add project</T>
              </span>
            </MenuTrigger>
            <MenuPopup align="end">
              {others.map((folder) => (
                <MenuItem key={folder.path} onClick={() => follow(folder)}>
                  {folder.title}
                </MenuItem>
              ))}
            </MenuPopup>
          </Menu>
        </div>
      </WorkspacePageHeader>
      <div className="topbar-scroll-fade scrollbar-gutter-both min-h-0 flex-1 overflow-y-auto">
        <WorkspacePageContainer className="gap-0">
          {elsewhere.length > 0 ? (
            <section aria-labelledby="updates-elsewhere" className="pb-6">
              <h2 id="updates-elsewhere" className="font-semibold text-base">
                <T>Other threads</T>
              </h2>
              <WaitingList items={elsewhere} />
            </section>
          ) : null}
          {sections.map((section) => (
            <FolderSection
              key={section.id}
              {...section}
              onDismiss={dismiss}
              onHide={() => hide(section.id)}
            />
          ))}
          {sections.length === 0 && elsewhere.length === 0 ? (
            <p className="py-10 text-center text-muted-foreground text-sm">
              <T>Add a project to see what it needs and where you left off.</T>
            </p>
          ) : null}
          <p className="pt-4 text-muted-foreground text-xs">
            {gt`${NEXT_WAITING_SHORTCUT} opens the next thread that needs you, from anywhere.`}
          </p>
        </WorkspacePageContainer>
      </div>
    </SidebarInset>
  );
}

function FolderSection(props: {
  readonly folder: UpdatesFolder;
  readonly state: Atom.Type<ReturnType<typeof updatesFolderAtom>> | null;
  readonly latest: EnvironmentThreadShell | null;
  readonly running: ReadonlyArray<EnvironmentThreadShell>;
  readonly own: ReadonlyArray<WaitingThread>;
  readonly ask: string | null;
  readonly askKey: string;
  readonly idleChanges: boolean;
  readonly changesKey: string;
  readonly onDismiss: (key: string) => void;
  readonly onHide: () => void;
}) {
  const { folder, state, latest, running, own } = props;
  const gt = useGT();
  const router = useRouter();
  const startThread = useNewThreadHandler();
  const notes = state?.notes ?? null;
  const headingId = useId();
  const said = latest && notes?.now == null ? lastWords(latest).split("\n")[0] : null;
  const changedFiles = state?.changedFiles ?? 0;
  const changes = gt`${plural({ count: changedFiles }, { one: part`${{ count: changedFiles }} changed file`, other: part`${{ count: changedFiles }} changed files` })}`;
  const newThread = () => {
    if (folder.project === null) return;
    const { project, path, title } = folder;
    void startThread(scopeProjectRef(project.environmentId, project.id), {
      prompt: notes
        ? gt`Continue work on ${title} in ${path}. Read PROGRESS.md there first, then tell me where things stand and what you suggest doing next.`
        : gt`Continue work on ${title} in ${path}. Look at the recent changes there first, then tell me where things stand and what you suggest doing next.`,
    });
  };
  return (
    <section aria-labelledby={headingId} className="border-border border-t py-5 first:border-t-0">
      <div className="flex items-start gap-3">
        <div className="flex min-h-7 min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
          <h2 id={headingId} className="font-semibold text-base">
            {folder.title}
          </h2>
          {running.length > 0 ? (
            <span className="flex items-center gap-1.5 text-info-foreground text-xs">
              <span aria-hidden className="size-1.5 rounded-full bg-info" />
              {gt`${plural({ count: running.length }, { one: part`${{ count: running.length }} thread working`, other: part`${{ count: running.length }} threads working` })}`}
            </span>
          ) : null}
          <span className="min-w-0 truncate text-muted-foreground text-xs">
            {state?.branch ?? null}
            {state?.branch && state.changedFiles > 0 && !props.idleChanges ? `, ${changes}` : null}
          </span>
        </div>
        <span className="shrink-0 text-muted-foreground text-xs leading-7">
          {latest ? <RelativeTime timestamp={latest.updatedAt} /> : null}
        </span>
        <IconAction label={gt`Hide ${folder.title}`} onClick={props.onHide}>
          <EyeOffIcon />
        </IconAction>
      </div>
      <WaitingList items={own} />
      {props.ask !== null ? (
        <Row
          title={props.ask}
          detail={notes?.date ? gt`From your notes, ${notes.date}` : gt`From your notes`}
          action={
            <IconAction
              label={gt({ context: "verb, close a notification" })`Dismiss`}
              onClick={() => props.onDismiss(props.askKey)}
            >
              <XIcon />
            </IconAction>
          }
        />
      ) : null}
      {props.idleChanges ? (
        <Row
          title={changes}
          detail={gt`Not committed, and no thread is working here`}
          action={
            <IconAction
              label={gt({ context: "verb, close a notification" })`Dismiss`}
              onClick={() => props.onDismiss(props.changesKey)}
            >
              <XIcon />
            </IconAction>
          }
        />
      ) : null}
      <dl className="mt-2 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
        {notes?.now || said ? (
          <Fact label={notes?.now ? gt`Now` : gt`Last reply`}>{notes?.now ?? said}</Fact>
        ) : null}
        {notes?.next ? <Fact label={gt`Next`}>{notes.next}</Fact> : null}
        {notes?.date && props.ask === null ? (
          <Fact label={gt`Notes from`}>{notes.date}</Fact>
        ) : null}
      </dl>
      {state?.notesMissing && !said ? (
        <p className="mt-2 text-muted-foreground text-sm">
          <T>This project has no PROGRESS.md yet.</T>
        </p>
      ) : state?.notesFailed ? (
        <p className="mt-2 text-muted-foreground text-sm">
          <T>The notes could not be read.</T>
        </p>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-2">
        {latest ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => openThread(router, scopeThreadRef(latest.environmentId, latest.id))}
          >
            <T>Open last thread</T>
          </Button>
        ) : null}
        {folder.project ? (
          <Button size="sm" variant="outline" onClick={newThread}>
            {notes ? <T>New thread with these notes</T> : <T>New thread</T>}
          </Button>
        ) : null}
      </div>
    </section>
  );
}

function WaitingList({ items }: { readonly items: ReadonlyArray<WaitingThread> }) {
  const m = useMessages();
  const router = useRouter();
  return items.map((item) => (
    <Row
      key={scopedThreadKey(item.threadRef)}
      title={item.thread.title}
      urgent={isUrgent(item.kind)}
      detail={
        <>
          {m(WAITING_LABEL[item.kind])}
          {", "}
          <RelativeTime timestamp={new Date(item.at).toISOString()} />
        </>
      }
      action={
        <Button
          size="sm"
          variant={isUrgent(item.kind) ? "default" : "outline"}
          onClick={() => openThread(router, item.threadRef)}
        >
          <T>Open thread</T>
        </Button>
      }
    />
  ));
}

function Row(props: {
  readonly title: string;
  readonly detail: ReactNode;
  readonly action: ReactNode;
  readonly urgent?: boolean;
}) {
  return (
    <div className="mt-2 flex items-center gap-3 rounded-lg bg-muted/50 py-2 ps-3 pe-2">
      <div className="min-w-0 flex-1">
        <p className="wrap-anywhere font-medium text-sm">{props.title}</p>
        <p
          className={cn(
            "text-xs",
            props.urgent ? "text-warning-foreground" : "text-muted-foreground",
          )}
        >
          {props.detail}
        </p>
      </div>
      {props.action}
    </div>
  );
}

function Fact({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="wrap-anywhere min-w-0">{children}</dd>
    </>
  );
}

function IconAction(props: {
  readonly label: string;
  readonly onClick: () => void;
  readonly children: ReactNode;
}) {
  return (
    <SharedTooltipTrigger
      render={
        <Button aria-label={props.label} size="icon-sm" variant="ghost" onClick={props.onClick} />
      }
      label={props.label}
    >
      {props.children}
    </SharedTooltipTrigger>
  );
}
