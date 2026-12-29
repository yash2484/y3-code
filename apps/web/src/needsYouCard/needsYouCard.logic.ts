import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  buildPendingUserInputAnswers,
  type PendingUserInputAnswer,
} from "@t3tools/client-runtime/state/pending-user-input";
import {
  approvalTextParts,
  type PendingThreadRequests,
  type ThreadPendingApproval,
  type ThreadPendingUserInput,
} from "@t3tools/client-runtime/state/thread-requests";
import {
  effectiveSnoozed,
  hasUnseenRunFailure,
} from "@t3tools/client-runtime/state/thread-settled";
import { resolveThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import type { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ProviderApprovalDecision } from "@t3tools/contracts/providerPolicy";
import * as DateTime from "effect/DateTime";
import { msg } from "gt-react";

import { resolveBackgroundThreadRequest } from "../components/backgroundThreadAnnouncement";
import type { MessageResolver } from "../i18n/messages";

export const REMIND_LATER_MS = 10 * 60_000;
// The card is for short decisions. Anything longer is answered in the chat, where all of it shows.
const CARD_TEXT_LIMIT = { length: 2_000, namedRuns: 40, tailLength: 0, tailNamedRuns: 0 };
const MAX_CARD_OPTIONS = 5;
const MAX_DID_LENGTH = 700;

export type NeedsYouKind = "approval" | "question" | "failed" | "limited" | "other";

export interface NeedsYouItem {
  /** Names this one ask, so dismissing it does not hide the thread's next one. */
  readonly key: string;
  readonly kind: NeedsYouKind;
  readonly threadRef: ScopedThreadRef;
  readonly thread: EnvironmentThreadShell;
  /** When it started waiting, in epoch milliseconds. */
  readonly at: number;
}

const epoch = (value: string | null | undefined) => {
  const at = Date.parse(value ?? "");
  return Number.isFinite(at) ? at : null;
};

/** Whether a thread is one the user still has in front of them. */
export const isOpenThread = (thread: EnvironmentThreadShell, now: string) =>
  thread.archivedAt === null &&
  thread.settledOverride !== "settled" &&
  // A side chat's requests reach the user through its parent.
  thread.lineage.sideChat !== true &&
  !effectiveSnoozed(thread, { now });

/** What waits on the user, longest wait first. `since` leaves out failures from before the card ran. */
export function collectNeedsYouItems(
  threads: ReadonlyArray<EnvironmentThreadShell>,
  options: { readonly since: number; readonly now: number },
): ReadonlyArray<NeedsYouItem> {
  const now = new Date(options.now).toISOString();
  const items: NeedsYouItem[] = [];
  for (const thread of threads) {
    if (!isOpenThread(thread, now)) continue;
    const listStatus = resolveThreadListStatus(thread);
    const status =
      listStatus === "ready" && thread.latestRun?.status === "failed" ? "failed" : listStatus;
    const request = thread.source.pendingRuntimeRequest;
    let kind: NeedsYouKind;
    if (status === "approval" || status === "input") {
      // A subagent's request, or a secret only the chat may take, has no answer here.
      const own = resolveBackgroundThreadRequest(thread).requestId !== null;
      kind =
        !own || request?.userOnly === true
          ? "other"
          : status === "approval"
            ? "approval"
            : "question";
    } else if (status === "action" || status === "request") {
      kind = "other";
    } else if (status === "failed" || status === "limited") {
      const failedAt = epoch(thread.latestRun?.completedAt);
      if (failedAt === null || failedAt < options.since || !hasUnseenRunFailure(thread)) continue;
      kind = status;
    } else {
      continue;
    }
    const threadRef = scopeThreadRef(thread.environmentId, thread.id);
    const requested = request ? DateTime.toEpochMillis(request.createdAt) : null;
    items.push({
      key: `${scopedThreadKey(threadRef)}|${status}|${request?.id ?? thread.latestRun?.runId ?? ""}`,
      kind,
      threadRef,
      thread,
      at:
        requested ?? epoch(thread.latestRun?.completedAt) ?? epoch(thread.updatedAt) ?? options.now,
    });
  }
  return items.toSorted((left, right) => left.at - right.at || left.key.localeCompare(right.key));
}

export interface CardAction {
  readonly id: string;
  readonly label: string;
  readonly detail?: string;
  readonly kind?: "primary" | "more" | "option";
}

/** What a card says and offers. The helper draws it as is. */
export interface CardContent {
  readonly status: string;
  readonly who: string;
  readonly at: number;
  readonly ask: string;
  readonly code?: string;
  readonly note?: string;
  readonly did: string;
  readonly typed: boolean;
  readonly actions: ReadonlyArray<CardAction>;
}

export type CardAnswer =
  | {
      readonly type: "approval";
      readonly requestId: RuntimeRequestId;
      readonly decision: ProviderApprovalDecision;
    }
  | {
      readonly type: "question";
      readonly requestId: RuntimeRequestId;
      readonly answers: Record<string, PendingUserInputAnswer>;
    }
  | { readonly type: "continue" };

export interface NeedsYouCard {
  readonly content: CardContent;
  /** The answer a click or typed text stands for, or null when it is not one this card offers. */
  readonly answer: (action: string, text: string | null) => CardAnswer | null;
}

/** All of `text`, with invisible characters named, or null when it is too long to show in full. */
function wholeText(text: string): string | null {
  const scan = approvalTextParts(text, CARD_TEXT_LIMIT);
  if (scan.hiddenLength > 0) return null;
  return scan.parts.map((part) => (part.named ? `[${part.text}]` : part.text)).join("");
}

/** An agent's Markdown message as plain text, without its code and tables. */
export function plainText(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?(?:```|$)/g, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s*\|.*$/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "• ")
    .replace(/\*\*|`/g, "")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

/** The start of an agent's Markdown message as plain text. */
export function plainReply(markdown: string): string {
  const text = plainText(markdown);
  return text.length > MAX_DID_LENGTH ? `${text.slice(0, MAX_DID_LENGTH).trimEnd()}…` : text;
}

/** The request the thread's row names, so answering it moves the card on to the next one. */
const named = <T extends { readonly requestId: string }>(
  item: NeedsYouItem,
  requests: ReadonlyArray<T> | undefined,
) =>
  requests?.find((request) => request.requestId === item.thread.source.pendingRuntimeRequest?.id);

export function buildNeedsYouCard(input: {
  readonly item: NeedsYouItem;
  readonly projectTitle: string | null;
  /** Null when the request's details did not load; the card then only opens the chat. */
  readonly requests: PendingThreadRequests | null;
  /** The agent's last message, or null when it did not load. */
  readonly reply: string | null;
  readonly canOperate: boolean;
  readonly error: string | null;
  readonly m: MessageResolver;
}): NeedsYouCard {
  const { item, requests, m } = input;
  const base = {
    who:
      input.projectTitle === null
        ? item.thread.title
        : `${input.projectTitle} · ${item.thread.title}`,
    at: item.at,
    did: input.reply ?? "",
    typed: false,
    ...(input.error === null ? {} : { note: input.error }),
  };
  const openOnly = (status: string, ask: string): NeedsYouCard => ({
    content: {
      ...base,
      status,
      ask,
      actions: [{ id: "open", label: m(msg("Open chat")), kind: "primary" }],
    },
    answer: () => null,
  });
  if (item.kind === "approval") {
    const status = m(msg("Needs approval"));
    const approval = named(item, requests?.approvals);
    return (
      (approval && input.canOperate ? approvalCard(base, status, approval, m) : null) ??
      openOnly(status, m(msg("Open the chat to review this request")))
    );
  }
  if (item.kind === "question") {
    const status = m(msg("Has a question"));
    const request = named(item, requests?.userInputs);
    return (
      (request && input.canOperate ? questionCard(base, status, request) : null) ??
      openOnly(
        status,
        request?.questions.length === 1
          ? clip(request.questions[0]!.question)
          : m(msg("Open the chat to answer")),
      )
    );
  }
  if (item.kind === "failed") {
    const status = m(msg("Stopped with an error"));
    const error = item.thread.source.lastError;
    const ask = m(msg("It could not finish"));
    if (!input.canOperate) return openOnly(status, ask);
    return {
      content: {
        ...base,
        status,
        ask,
        ...(error ? { code: clip(error) } : {}),
        actions: [{ id: "continue", label: m(msg("Tell it to continue")), kind: "primary" }],
      },
      answer: (action) => (action === "continue" ? { type: "continue" } : null),
    };
  }
  if (item.kind === "limited") {
    return openOnly(m(msg("Usage limit reached")), m(msg("It stopped until your limit resets")));
  }
  return openOnly(m(msg("Needs you")), m(msg("Open the chat to see what it needs")));
}

const clip = (text: string) => (text.length > 500 ? `${text.slice(0, 500).trimEnd()}…` : text);

type CardBase = Pick<CardContent, "who" | "at" | "did" | "typed" | "note">;

export const APPROVAL_QUESTION = {
  command: msg("Run this command?"),
  "file-change": msg("Make this file change?"),
  "file-read": msg("Read this file?"),
  permission: msg("Allow this?"),
  "mcp-elicitation": msg("Allow this?"),
} satisfies Record<ThreadPendingApproval["requestKind"], string>;

function approvalCard(
  base: CardBase,
  status: string,
  approval: ThreadPendingApproval,
  m: MessageResolver,
): NeedsYouCard | null {
  // Approving from here is only fair when the whole request is on the card.
  const code = approval.detail && !approval.pushHooks ? wholeText(approval.detail) : null;
  if (code === null || approval.responseCapability !== "live") return null;
  const options = approval.options ?? [
    {
      decision: "accept" as const,
      label: m(msg({ context: "verb, response to an approval request" })`Approve`),
    },
    {
      decision: "decline" as const,
      label: m(msg({ context: "verb, response to an approval request" })`Decline`),
    },
    { decision: "acceptForSession" as const, label: m(msg("Always allow this session")) },
    {
      decision: "cancel" as const,
      label: m(msg({ context: "verb, response to an approval request" })`Cancel`),
    },
  ];
  // Choices that carry a warning or outlast the session stay in the chat, which explains them.
  const offered = options.filter(
    (option) =>
      option.warning === undefined &&
      option.scope !== "project" &&
      option.decision !== "acceptAlways",
  );
  const main = (["accept", "decline"] as const).flatMap(
    (decision) => offered.find((option) => option.decision === decision) ?? [],
  );
  if (main.length === 0) return null;
  const reason = approval.reason ? wholeText(approval.reason) : null;
  const note = base.note ?? reason;
  return {
    content: {
      ...base,
      status,
      ask: approval.appName
        ? m(msg`${{ app: approval.appName }} asks for permission`)
        : m(APPROVAL_QUESTION[approval.requestKind]),
      code,
      ...(note ? { note } : {}),
      actions: [
        ...main.map((option) => ({
          id: option.decision,
          label: option.label,
          ...(option.decision === "accept" ? { kind: "primary" as const } : {}),
        })),
        ...offered
          .filter((option) => !main.includes(option))
          .map((option) => ({ id: option.decision, label: option.label, kind: "more" as const })),
      ],
    },
    answer: (action) => {
      const option = offered.find((candidate) => candidate.decision === action);
      return option
        ? { type: "approval", requestId: approval.requestId, decision: option.decision }
        : null;
    },
  };
}

function questionCard(
  base: CardBase,
  status: string,
  request: ThreadPendingUserInput,
): NeedsYouCard | null {
  const [question] = request.questions;
  if (
    question === undefined ||
    request.questions.length !== 1 ||
    request.responseCapability === "not_resumable" ||
    question.multiSelect ||
    question.initialAnswer !== undefined ||
    question.options.length > MAX_CARD_OPTIONS ||
    question.options.some((option) => option.preview !== undefined)
  ) {
    return null;
  }
  const ask = wholeText(question.question);
  const typed = question.allowCustomAnswer !== false;
  if (ask === null || (!typed && question.options.length === 0)) return null;
  return {
    content: {
      ...base,
      status,
      ask,
      typed,
      actions: question.options.map((option, index) => ({
        id: `option-${index}`,
        label: option.label,
        detail: option.description,
        kind: "option",
      })),
    },
    answer: (action, text) => {
      const index = /^option-(\d+)$/.exec(action)?.[1];
      const option = index === undefined ? undefined : question.options[Number(index)];
      const draft = option
        ? { selectedOptionValues: [option.value ?? option.label] }
        : action === "answer" && typed && text?.trim()
          ? { customAnswer: text }
          : null;
      const answers =
        draft === null
          ? null
          : buildPendingUserInputAnswers(request.questions, { [question.id]: draft });
      return answers === null ? null : { type: "question", requestId: request.requestId, answers };
    },
  };
}

/** Which waiting items are on offer, and which one the card shows. */
export function createNeedsYouDeck() {
  const dismissed = new Set<string>();
  const hiddenUntil = new Map<string, number>();
  let currentKey: string | null = null;
  const forget = (key: string) => {
    dismissed.delete(key);
    hiddenUntil.delete(key);
  };
  return {
    /** The card to show with its place in the list. A new arrival never replaces the one on screen. */
    current(items: ReadonlyArray<NeedsYouItem>, now: number) {
      const waiting = new Set(items.map((item) => item.key));
      for (const key of [...dismissed, ...hiddenUntil.keys()]) if (!waiting.has(key)) forget(key);
      const shown = items.filter(
        (item) => !dismissed.has(item.key) && (hiddenUntil.get(item.key) ?? 0) <= now,
      );
      const index = Math.max(
        0,
        shown.findIndex((item) => item.key === currentKey),
      );
      const item = shown[index] ?? null;
      currentKey = item?.key ?? null;
      return item === null
        ? null
        : { item, index, count: shown.length, keys: shown.map((entry) => entry.key) };
    },
    show: (key: string) => {
      currentKey = key;
    },
    dismiss: (key: string) => {
      dismissed.add(key);
    },
    restore: forget,
    remindLater: (key: string, now: number) => {
      hiddenUntil.set(key, now + REMIND_LATER_MS);
    },
    /** When the next reminder is due, or null. */
    nextReminder: (now: number) => {
      const due = [...hiddenUntil.values()].filter((at) => at > now);
      return due.length === 0 ? null : Math.min(...due);
    },
  };
}
