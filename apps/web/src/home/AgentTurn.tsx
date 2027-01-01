import { useAtomValue } from "@effect/atom-react";
import type { RunId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { part, plural, T, useGT } from "gt-react";
import { useId, useState } from "react";

import { cn } from "../lib/utils";
import { plainText } from "../needsYouCard/needsYouCard.logic";
import { Section } from "./AgentProgress";
import { shortNote, stepsBefore, type TurnStep } from "./home.logic";
import { FOCUS_RING } from "./homeParts";
import { agentTurnAtom } from "./turnSteps";

const SHOWN = 3;

/** What the user last asked and what the agent has done about it, in its own words. */
export function AgentTurn(props: {
  readonly threadRef: ScopedThreadRef;
  /** The run whose last note the row already shows, if it shows one. */
  readonly notedRunId: RunId | null;
}) {
  const turn = useAtomValue(agentTurnAtom(props.threadRef));
  const gt = useGT();
  const listId = useId();
  const [isWhole, setIsWhole] = useState(false);
  if (turn === null) return null;
  const ask = turn.ask === null ? "" : plainText(turn.ask);
  const steps = stepsBefore(turn, props.notedRunId);
  // One more step takes no more room than the button for it.
  const more = steps.length > SHOWN + 1 ? steps.length - SHOWN : 0;
  if (ask === "" && steps.length === 0) return null;
  return (
    <Section title={<T>This turn</T>} isWide>
      <div className="flex max-w-prose flex-col items-start gap-2 text-sm">
        {ask === "" ? null : (
          <p className="wrap-anywhere line-clamp-2 text-muted-foreground" dir="auto">
            {gt`You: ${{ message: ask }}`}
          </p>
        )}
        {turn.isPartial ? (
          <p className="text-muted-foreground">
            <T>Some steps are only in the chat.</T>
          </p>
        ) : null}
        {more > 0 ? (
          <button
            type="button"
            aria-expanded={isWhole}
            aria-controls={listId}
            className={cn("rounded-sm text-muted-foreground hover:text-foreground", FOCUS_RING)}
            onClick={() => setIsWhole(!isWhole)}
          >
            {isWhole
              ? gt`Show fewer steps`
              : gt`${plural({ count: more }, { one: part`Show ${{ count: more }} earlier step`, other: part`Show ${{ count: more }} earlier steps` })}`}
          </button>
        ) : null}
        {steps.length > 0 ? (
          <ol id={listId} className={cn("w-full", isWhole && "max-h-80 overflow-y-auto")}>
            {(isWhole ? steps : steps.slice(more)).map((step) => (
              <Step key={step.id} step={step} />
            ))}
          </ol>
        ) : null}
      </div>
    </Section>
  );
}

function Step({ step }: { readonly step: TurnStep }) {
  const gt = useGT();
  const { commands, files } = step;
  const did = [
    commands > 0 &&
      gt`${plural({ count: commands }, { one: part`${{ count: commands }} command`, other: part`${{ count: commands }} commands` })}`,
    files > 0 &&
      gt`${plural({ count: files }, { one: part`${{ count: files }} file changed`, other: part`${{ count: files }} files changed` })}`,
  ].filter((text) => text !== false);
  return (
    <li className="group relative flex gap-3 pb-2 last:pb-0">
      <span aria-hidden className="flex h-lh shrink-0 items-center">
        <span className="size-1.5 rounded-full bg-muted-foreground" />
      </span>
      <span
        aria-hidden
        className="absolute start-0.75 top-4.5 -bottom-0.5 w-px -translate-x-1/2 bg-border group-last:hidden"
      />
      <span className="wrap-anywhere min-w-0 text-pretty" dir="auto">
        {shortNote(step.note)}
        {did.length > 0 ? (
          <>
            {" "}
            <span className="whitespace-nowrap text-muted-foreground">{did.join(" · ")}</span>
          </>
        ) : null}
      </span>
    </li>
  );
}
