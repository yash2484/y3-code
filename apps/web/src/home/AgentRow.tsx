import { useAtomValue } from "@effect/atom-react";
import {
  resolveProjectDisplayTitle,
  selectProjectGroupingSettings,
} from "@t3tools/client-runtime/state/project-grouping";
import {
  isOrchestrationV2WorkActive,
  orchestrationV2SubagentDisplayStatus,
} from "@t3tools/contracts/orchestrationV2";
import { msg, part, plural, T, useGT, useMessages } from "gt-react";
import { FolderCodeIcon } from "lucide-react";
import { useId } from "react";

import { AgentElapsed } from "../components/chat/AgentElapsed";
import { ProjectFavicon } from "../components/ProjectFavicon";
import { RelativeTime } from "../components/RelativeTime";
import { type FaceMode, showsFace } from "../faces/faces.logic";
import { ThreadFace } from "../faces/ThreadFace";
import { useClientSettings } from "../hooks/useSettings";
import { cn } from "../lib/utils";
import { useProjects } from "../state/entities";
import { environmentThreadDetails } from "../state/threads";
import { textDirection } from "../textDirection";
import { AgentDetails } from "./AgentDetails";
import { Chevron } from "./Chevron";
import {
  type ActiveThread,
  currentRunId,
  isDisconnected,
  moodOf,
  startedAt,
  threadKeyOf,
} from "./home.logic";
import {
  FOCUS_RING,
  NOT_LOADED,
  refOf,
  ROW,
  ROW_HOVER,
  useResult,
  useSummaryRow,
  WAITING_LABEL,
} from "./homeParts";
import { HOME_THREAD_ATTRIBUTE } from "./homeState";
import { progressNoteAtom } from "./progressNote";

const ENDED_LABEL = { ...WAITING_LABEL, stopped: msg("Stopped") };
const LINE = "wrap-anywhere col-start-2 -col-end-1 line-clamp-2 text-sm";

/** One agent: a button that says where it stands, and its details below while it is open. */
export function AgentRow(props: {
  readonly item: ActiveThread;
  readonly loaded: boolean;
  readonly isOpen: boolean;
  readonly faces: FaceMode;
  readonly onToggle: () => void;
}) {
  const { item, isOpen, faces } = props;
  const { row, loaded } = useSummaryRow(props.loaded);
  const { thread, waiting, ended } = item;
  const gt = useGT();
  const m = useMessages();
  const detailsId = useId();
  const threadRef = refOf(thread);
  const runId = currentRunId(thread);
  const progress = useAtomValue(
    loaded && !ended && runId !== null ? progressNoteAtom(threadRef, runId) : NOT_LOADED,
  );
  const result = useResult(thread, ended, loaded);
  const note = ended ? result : progress;
  const requests = useAtomValue(
    loaded && (waiting?.kind === "approval" || waiting?.kind === "question")
      ? environmentThreadDetails.pendingRequestsAtom(threadRef)
      : NOT_LOADED,
  );
  const subagents = useAtomValue(
    loaded ? environmentThreadDetails.subagentsSourceAtom(threadRef) : NOT_LOADED,
  );
  const count = (subagents?.subagents ?? []).filter((subagent) =>
    isOrchestrationV2WorkActive(orchestrationV2SubagentDisplayStatus(subagent)),
  ).length;
  const projects = useProjects();
  const grouping = useClientSettings(selectProjectGroupingSettings);
  const project = projects.find(
    (candidate) =>
      candidate.environmentId === thread.environmentId && candidate.id === thread.projectId,
  );
  const ask =
    requests?.approvals[0]?.detail ?? requests?.userInputs[0]?.questions[0]?.question ?? null;
  const since = startedAt(thread);
  const endedAt = thread.latestRun?.completedAt;
  const mood = moodOf(item);
  return (
    <li className={ROW} ref={row}>
      <button
        type="button"
        {...{ [HOME_THREAD_ATTRIBUTE]: threadKeyOf(thread) }}
        aria-expanded={isOpen}
        aria-controls={detailsId}
        className={cn(
          "grid w-full items-center gap-x-3 rounded-[inherit] px-4 py-3.5 text-start",
          faces === "none"
            ? "grid-cols-[1.25rem_minmax(0,1fr)_auto_0.875rem] gap-y-1.5"
            : "grid-cols-[33px_minmax(0,1fr)_auto_0.875rem] gap-y-1",
          FOCUS_RING,
          ROW_HOVER,
        )}
        onClick={props.onToggle}
      >
        {showsFace(faces, mood) ? (
          <ThreadFace seed={thread.id} mood={mood} className="row-span-2 self-start" />
        ) : project ? (
          <ProjectFavicon project={project} className="size-5 justify-self-center" />
        ) : (
          <FolderCodeIcon
            aria-hidden
            className="size-5 justify-self-center text-muted-foreground"
          />
        )}
        <span className="flex min-w-0 gap-2 text-muted-foreground text-sm">
          <span className="truncate font-medium" dir={textDirection(thread.title)}>
            {thread.title}
          </span>
          {project ? (
            <span className="max-w-2/5 shrink-0 truncate">
              {resolveProjectDisplayTitle(project, projects, grouping)}
            </span>
          ) : null}
        </span>
        <span className="text-muted-foreground text-sm tabular-nums">
          {ended ? (
            endedAt ? (
              <RelativeTime timestamp={endedAt} />
            ) : null
          ) : since ? (
            <AgentElapsed
              compact
              agent={{ status: "running", startedAt: since, completedAt: null }}
            />
          ) : null}
        </span>
        <span className="text-muted-foreground">
          <Chevron isOpen={isOpen} />
        </span>
        {loaded && !(ended && note === "") ? (
          <span
            className={cn(
              "wrap-anywhere col-start-2 -col-end-1 line-clamp-2 min-h-lh max-w-prose text-pretty text-base leading-snug",
              note === "" && "text-muted-foreground",
            )}
          >
            {note === "" ? <T>Getting started</T> : note}
          </span>
        ) : null}
        {ended ? (
          <span className={cn(LINE, "text-muted-foreground")}>{m(ENDED_LABEL[ended])}</span>
        ) : waiting && !isOpen ? (
          <span className={cn(LINE, "text-warning-foreground")}>
            {ask
              ? gt`${{ status: m(WAITING_LABEL[waiting.kind]) }}: ${{ ask }}`
              : m(WAITING_LABEL[waiting.kind])}
          </span>
        ) : isDisconnected(thread) && !isOpen ? (
          <span className={cn(LINE, "text-muted-foreground")}>
            <T>Not connected, so this may be out of date</T>
          </span>
        ) : null}
        {count > 0 && !isOpen ? (
          <span className={cn(LINE, "text-muted-foreground")}>
            {gt`${plural({ count }, { one: part`${{ count }} subagent working`, other: part`${{ count }} subagents working` })}`}
          </span>
        ) : null}
      </button>
      <div id={detailsId} hidden={!isOpen}>
        {isOpen ? <AgentDetails item={item} project={project ?? null} faces={faces} /> : null}
      </div>
    </li>
  );
}
