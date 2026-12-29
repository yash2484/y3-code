import type { PendingThreadRequests } from "@t3tools/client-runtime/state/thread-requests";

import type { MessageResolver } from "../i18n/messages";
import { buildNeedsYouCard, type NeedsYouCard } from "../needsYouCard/needsYouCard.logic";
import { type ActiveThread, oldestFirst } from "./home.logic";

/** A question short enough to answer outside the chat, by the needs-you card's rules, or null. */
export function questionCardOf(
  { waiting }: ActiveThread,
  requests: PendingThreadRequests | null,
  m: MessageResolver,
): NeedsYouCard | null {
  const [first] = oldestFirst(requests?.userInputs ?? []);
  if (
    waiting?.kind !== "question" ||
    first === undefined ||
    first.requestId !== waiting.thread.source.pendingRuntimeRequest?.id
  ) {
    return null;
  }
  const card = buildNeedsYouCard({
    item: { ...waiting, kind: "question" },
    projectTitle: null,
    requests,
    reply: null,
    canOperate: true,
    error: null,
    m,
  });
  const { typed, actions } = card.content;
  return typed || actions.some((action) => action.kind === "option") ? card : null;
}
