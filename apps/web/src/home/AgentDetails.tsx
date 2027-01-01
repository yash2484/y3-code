import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import { turnHasChanges } from "@t3tools/client-runtime/state/thread-repositories";
import { isCompleteTurnItemRow } from "@t3tools/client-runtime/state/threads";
import {
  isOrchestrationV2WorkActive,
  orchestrationV2SubagentDisplayStatus,
} from "@t3tools/contracts/orchestrationV2";
import { part, plural, T, useGT } from "gt-react";

import { DiffStatLabel } from "../components/chat/DiffStatLabel";
import type { FaceMode } from "../faces/faces.logic";
import { cn } from "../lib/utils";
import { useThreadCheckpointSummaries } from "../state/entities";
import { environmentThreadDetails } from "../state/threads";
import { AgentAsk } from "./AgentAsk";
import { Activity, Section, Subagents } from "./AgentProgress";
import { AgentReply } from "./AgentReply";
import { AgentTurn } from "./AgentTurn";
import {
  type ActiveThread,
  changedFiles,
  currentActivity,
  currentRunId,
  threadKeyOf,
} from "./home.logic";
import { refOf } from "./homeParts";
import { focusThreadOnHome } from "./homeState";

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
      <AgentAsk
        item={item}
        requests={requests}
        hasReplyBox
        onAnswered={() => focusThreadOnHome(threadKeyOf(thread))}
      />
      {activity !== null && isCompleteTurnItemRow(activity) ? (
        <Section title={<T>Right now</T>} isWide>
          <Activity row={activity} root={root} />
        </Section>
      ) : null}
      <AgentTurn
        threadRef={threadRef}
        notedRunId={ended === undefined || ended === "finished" ? runId : null}
      />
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
