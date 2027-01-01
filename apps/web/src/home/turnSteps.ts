import { parseThreadKey, threadKey } from "@t3tools/client-runtime/state/entities";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Equal from "effect/Equal";
import * as Option from "effect/Option";
import * as Atom from "effect/reactivity/Atom";

import { environmentThreadDetails } from "../state/threads";
import { currentTurn } from "./home.logic";

const agentTurnAtomFamily = Atom.family((key: string) =>
  Atom.make((get) => {
    const { data, history } = get(environmentThreadDetails.stateAtom(parseThreadKey(key)));
    const details = Option.getOrNull(data);
    return details && currentTurn(details, history);
  }).pipe(
    Atom.withEquality(Equal.equals),
    Atom.setIdleTTL(0),
    Atom.withLabel(`web-agent-turn:${key}`),
  ),
);
/** What the agent did since the user's last message, or null until the thread loads. */
export const agentTurnAtom = (ref: ScopedThreadRef) => agentTurnAtomFamily(threadKey(ref));
