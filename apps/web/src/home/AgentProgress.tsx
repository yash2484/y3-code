import {
  formatSubagentDisplayTitle,
  subagentCardPreview,
} from "@t3tools/client-runtime/state/subagent-display";
import { workEntryIconName } from "@t3tools/client-runtime/work-log/entry-icon";
import type {
  OrchestrationV2ProjectedTurnItem,
  OrchestrationV2Subagent,
} from "@t3tools/contracts/orchestrationV2";
import { part, plural, useGT, useMessages } from "gt-react";
import type { ReactNode } from "react";

import { workEntryDisplayLabel } from "../components/chat/MessagesTimeline.logic";
import { ToolActivityIconView } from "../components/chat/TimelineToolActivityIcon";
import { type FaceMode, showsFace } from "../faces/faces.logic";
import { ThreadFace } from "../faces/ThreadFace";
import { cn } from "../lib/utils";
import { deriveTimelineEntriesFromVisibleTurnItems } from "../session-logic";
import { headline } from "./home.logic";

/** One part of an open agent. */
export const Section = (props: {
  readonly title: ReactNode;
  readonly isWide?: boolean;
  readonly children: ReactNode;
}) => (
  <section className={cn("min-w-0", props.isWide && "@2xl:col-span-full")}>
    <h3 className="pb-1 font-medium text-muted-foreground text-sm">{props.title}</h3>
    {props.children}
  </section>
);

/** The tool an agent is using, as its chat shows it. */
export function Activity(props: {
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

export function Subagents(props: {
  readonly working: ReadonlyArray<OrchestrationV2Subagent>;
  readonly faces: FaceMode;
  /** How many to show before the rest are only counted. */
  readonly limit?: number;
}) {
  const gt = useGT();
  const shown = props.working.slice(0, props.limit);
  const count = props.working.length - shown.length;
  return (
    <ul className="flex flex-col gap-1 text-sm">
      {shown.map((subagent) => {
        const progress = subagentCardPreview({ status: "running", progress: subagent.progress });
        return (
          <li key={subagent.id} className="flex items-center gap-2.5">
            {showsFace(props.faces, "working") ? (
              <ThreadFace seed={subagent.id} mood="working" className="size-[22px]" />
            ) : null}
            <span className={cn("truncate", progress ? "max-w-[60%] shrink-0" : "min-w-0")}>
              {formatSubagentDisplayTitle(subagent.title ?? headline(subagent.prompt))}
            </span>
            {progress ? (
              <span className="min-w-0 truncate text-muted-foreground">{progress}</span>
            ) : null}
          </li>
        );
      })}
      {count > 0 ? (
        <li className="text-muted-foreground">
          {gt`${plural({ count }, { one: part`${{ count }} more`, other: part`${{ count }} more` })}`}
        </li>
      ) : null}
    </ul>
  );
}
