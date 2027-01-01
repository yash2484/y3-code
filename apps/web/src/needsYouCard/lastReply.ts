import { parseThreadKey, threadKey } from "@t3tools/client-runtime/state/entities";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Option from "effect/Option";
import * as Atom from "effect/reactivity/Atom";

import { environmentThreadDetails } from "../state/threads";
import { plainReply, plainText } from "./needsYouCard.logic";

/**
 * The agent's last finished message as plain text, "" when it has none, or null until the thread
 * loads. The server leaves `latestVisibleMessage` empty in thread lists, so this reads the thread.
 */
const lastReplyAtomFamily = Atom.family((key: string) =>
  Atom.make((get) => {
    const thread = Option.getOrNull(
      get(environmentThreadDetails.stateAtom(parseThreadKey(key))).data,
    );
    if (thread === null) return null;
    const row = thread.visibleTurnItems.findLast(
      ({ item }) =>
        item.type === "assistant_message" && !item.streaming && plainText(item.text) !== "",
    );
    return row?.item.type === "assistant_message" ? plainReply(row.item.text) : "";
  }).pipe(Atom.setIdleTTL(0), Atom.withLabel(`web-last-reply:${key}`)),
);
export const lastReplyAtom = (ref: ScopedThreadRef) => lastReplyAtomFamily(threadKey(ref));
