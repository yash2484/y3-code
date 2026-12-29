import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import {
  formatSubagentDisplayTitle,
  subagentCardPreview,
} from "@t3tools/client-runtime/state/subagent-display";
import { turnHasChanges } from "@t3tools/client-runtime/state/thread-repositories";
import { isCompleteTurnItemRow } from "@t3tools/client-runtime/state/threads";
import { workEntryIconName } from "@t3tools/client-runtime/work-log/entry-icon";
import {
  isOrchestrationV2WorkActive,
  type OrchestrationV2ProjectedTurnItem,
  type OrchestrationV2Subagent,
  orchestrationV2SubagentDisplayStatus,
} from "@t3tools/contracts/orchestrationV2";
import { type Msg, msg, part, plural, T, useGT, useMessages } from "gt-react";
import { CheckIcon, CircleDotIcon, CircleIcon } from "lucide-react";
import type { ReactNode } from "react";

import { DiffStatLabel } from "../components/chat/DiffStatLabel";
import { workEntryDisplayLabel } from "../components/chat/MessagesTimeline.logic";
import { ToolActivityIconView } from "../components/chat/TimelineToolActivityIcon";
import { type FaceMode, showsFace } from "../faces/faces.logic";
import { ThreadFace } from "../faces/ThreadFace";
import { cn } from "../lib/utils";
import {
  deriveTimelineEntriesFromVisibleTurnItems,
  findLatestTaskList,
  type TaskListPlan,
} from "../session-logic";
import { useThreadCheckpointSummaries } from "../state/entities";
import { environmentThreadDetails } from "../state/threads";
import { AgentAsk } from "./AgentAsk";
import { AgentReply } from "./AgentReply";
import {
  type ActiveThread,
  changedFiles,
  currentActivity,
  currentRunId,
  headline,
  planInUse,
} from "./home.logic";
import { refOf } from "./homeParts";

/** What an open agent asks, does and changed. Mounted only while its row is open. */
export function AgentDetails(props: {
  readonly item: ActiveThread;
  readonly project: EnvironmentProject | null;
  readonly faces: FaceMode;
}) {
  const { item, project, faces } = props;
  const { thread, ended } = item;
  const gt = useGT();
  const threadRef = refOf(thread);
  const projection =
    useAtomValue(environmentThreadDetails.quietThreadAtom(threadRef))?.projection ?? null;
  const requests = useAtomValue(environmentThreadDetails.pendingRequestsAtom(threadRef));
  const checkpoints = useThreadCheckpointSummaries(threadRef);
  const runId = currentRunId(thread);
  const root = thread.worktreePath ?? project?.workspaceRoot ?? null;
  const rows = projection?.visibleTurnItems ?? [];
  const isAsking = requests !== null && requests.approvals.length + requests.userInputs.length > 0;
  const activity = ended || isAsking ? null : currentActivity(rows, runId);
  const plan = planInUse(findLatestTaskList(projection), runId);
  // Before the run ends its checkpoint is missing or belongs to an earlier look at the folder.
  const checkpoint = ended
    ? (checkpoints.findLast((entry) => entry.runId === runId && turnHasChanges(entry)) ?? null)
    : null;
  const files = changedFiles(rows, checkpoint, runId, root);
  const working = (projection?.subagents ?? []).filter((subagent) =>
    isOrchestrationV2WorkActive(orchestrationV2SubagentDisplayStatus(subagent)),
  );
  const count = working.length;
  return (
    <div
      className={cn(
        "grid gap-x-8 gap-y-4 px-4 pt-1 pb-4 @2xl:grid-cols-2",
        faces === "none" ? "@2xl:ps-12" : "@2xl:ps-15.25",
      )}
    >
      {projection === null ? (
        <p className="text-muted-foreground text-sm @2xl:col-span-full">
          <T>Loading what it is doing</T>
        </p>
      ) : null}
      <AgentAsk item={item} requests={requests} />
      {activity !== null && isCompleteTurnItemRow(activity) ? (
        <Section title={<T>Right now</T>} isWide>
          <Activity row={activity} root={root} />
        </Section>
      ) : null}
      {plan !== null ? (
        <Section title={<T>Plan</T>}>
          <Plan plan={plan} />
        </Section>
      ) : null}
      {files.shown.length > 0 ? (
        <Section title={ended ? <T>Changed</T> : <T>Changed so far</T>}>
          <ul className="flex flex-col gap-1 text-sm">
            {files.shown.map((file) => (
              <li key={file.path} className="flex items-baseline gap-3">
                <span dir="ltr" className="min-w-0 truncate">
                  {file.name}
                </span>
                {file.lines ? <DiffStatLabel {...file.lines} layout="inline" /> : null}
              </li>
            ))}
            {files.more > 0 ? (
              <li className="text-muted-foreground">
                {gt`${plural({ count: files.more }, { one: part`${{ count: files.more }} more file`, other: part`${{ count: files.more }} more files` })}`}
              </li>
            ) : null}
          </ul>
        </Section>
      ) : null}
      {count > 0 ? (
        <Section
          title={gt`${plural({ count }, { one: part`${{ count }} subagent working`, other: part`${{ count }} subagents working` })}`}
        >
          <Subagents working={working} faces={faces} />
        </Section>
      ) : null}
      <div className="@2xl:col-span-full">
        <AgentReply item={item} requests={requests} />
      </div>
    </div>
  );
}

const Section = (props: {
  readonly title: ReactNode;
  readonly isWide?: boolean;
  readonly children: ReactNode;
}) => (
  <section className={cn("min-w-0", props.isWide && "@2xl:col-span-full")}>
    <h3 className="pb-1 font-medium text-muted-foreground text-sm">{props.title}</h3>
    {props.children}
  </section>
);

function Activity(props: {
  readonly row: OrchestrationV2ProjectedTurnItem;
  readonly root: string | null;
}) {
  const m = useMessages();
  const [entry] = deriveTimelineEntriesFromVisibleTurnItems({
    visibleTurnItems: [props.row],
    optimisticMessages: [],
    resolve: m,
  });
  if (entry?.kind !== "work") return null;
  return (
    <p className="flex items-start gap-2 text-sm">
      <span className="flex h-lh items-center">
        <ToolActivityIconView
          icon={undefined}
          fallbackName={workEntryIconName(entry.entry)}
          className="size-3.5 shrink-0"
          muted
        />
      </span>
      <span className="wrap-anywhere line-clamp-3 min-w-0">
        {workEntryDisplayLabel(entry.entry, props.root ?? undefined, m)}
      </span>
    </p>
  );
}

const STEP_LABEL = {
  pending: msg({ context: "task step that has not started" })`Pending`,
  running: msg("Running"),
  completed: msg("Completed"),
} satisfies Record<TaskListPlan["steps"][number]["status"], string | Msg>;

function Plan({ plan }: { readonly plan: TaskListPlan }) {
  const m = useMessages();
  return (
    <ul className="flex max-h-48 flex-col gap-1 overflow-y-auto rounded-sm text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
      {plan.steps.map((step) => (
        <li key={step.id} className="flex items-start gap-2">
          <span
            aria-hidden
            className={cn(
              "flex h-lh shrink-0 items-center [&>svg]:size-3.5",
              step.status === "completed"
                ? "text-success-foreground"
                : step.status === "running"
                  ? "text-primary"
                  : "text-muted-foreground",
            )}
          >
            {step.status === "completed" ? (
              <CheckIcon />
            ) : step.status === "running" ? (
              <CircleDotIcon />
            ) : (
              <CircleIcon />
            )}
          </span>
          <span
            className={cn(
              "wrap-anywhere min-w-0",
              step.status === "running" ? "font-medium" : "text-muted-foreground",
            )}
          >
            <span className="sr-only">{m(STEP_LABEL[step.status])}: </span>
            {step.text}
          </span>
        </li>
      ))}
    </ul>
  );
}

const Subagents = (props: {
  readonly working: ReadonlyArray<OrchestrationV2Subagent>;
  readonly faces: FaceMode;
}) => (
  <ul className="flex flex-col gap-1 text-sm">
    {props.working.map((subagent) => (
      <li key={subagent.id} className="flex items-center gap-2.5">
        {showsFace(props.faces, "working") ? (
          <ThreadFace seed={subagent.id} mood="working" className="size-[22px]" />
        ) : null}
        <span className="max-w-[60%] shrink-0 truncate">
          {formatSubagentDisplayTitle(subagent.title ?? headline(subagent.prompt))}
        </span>
        <span className="min-w-0 truncate text-muted-foreground">
          {subagentCardPreview({ status: "running", progress: subagent.progress })}
        </span>
      </li>
    ))}
  </ul>
);
