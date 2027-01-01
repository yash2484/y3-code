import { parseThreadKey, threadKey } from "@t3tools/client-runtime/state/entities";
import type { RunId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Option from "effect/Option";
import * as Atom from "effect/reactivity/Atom";
import { mSource, msg } from "gt-react";

import { plainText } from "../needsYouCard/needsYouCard.logic";
import { environmentThreadDetails } from "../state/threads";
import { shortNote } from "./home.logic";

/**
 * What the agent last said it is doing in one run, "" before it says anything, or null until the
 * thread loads. A message still being written waits, so the line does not grow word by word.
 */
const progressNoteAtomFamily = Atom.family((key: string) => {
  const [thread, runId] = JSON.parse(key) as [string, RunId];
  return Atom.make((get) => {
    const { data, history } = get(environmentThreadDetails.stateAtom(parseThreadKey(thread)));
    const details = Option.getOrNull(data);
    if (details === null) return null;
    const row = details.visibleTurnItems.findLast(
      ({ item }) =>
        item.type === "assistant_message" &&
        item.runId === runId &&
        !item.streaming &&
        plainText(item.text) !== "",
    );
    if (row?.item.type === "assistant_message") return shortNote(row.item.text);
    // A very long run loads without its middle, where its notes may be.
    return history.gaps?.length ? mSource(msg("Working")) : "";
  }).pipe(Atom.setIdleTTL(0), Atom.withLabel(`web-progress-note:${key}`));
});
export const progressNoteAtom = (ref: ScopedThreadRef, runId: RunId) =>
  progressNoteAtomFamily(JSON.stringify([threadKey(ref), runId]));
