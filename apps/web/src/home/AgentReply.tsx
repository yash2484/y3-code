import { useAtomValue } from "@effect/atom-react";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  type AtomCommandResult,
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  declinePendingApprovals,
  type PendingThreadRequests,
  sendApprovalFeedback,
} from "@t3tools/client-runtime/state/thread-requests";
import { parseCodexFeedbackCommand } from "@t3tools/client-runtime/state/threads";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import {
  isClearComposerCommand,
  isForkComposerCommand,
  parseSideChatCommand,
} from "@t3tools/shared/composerTrigger";
import { isUsageLimitsCommand } from "@t3tools/shared/usageLimits";
import { useRouter } from "@tanstack/react-router";
import * as Atom from "effect/reactivity/Atom";
import { T, useGT, useMessages } from "gt-react";
import { SendIcon } from "lucide-react";
import { useId, useRef, useState } from "react";

import { disarmFreshSession, readFreshSessionArm } from "../components/chat/freshSessionArms";
import { useSidebarThreadWorkActions } from "../components/sidebar/useSidebarThreadWorkActions";
import { Button } from "../components/ui/button";
import { Textarea } from "../components/ui/textarea";
import { stackedThreadToast, toastManager } from "../components/ui/toast";
import { newMessageId } from "../lib/utils";
import type { NeedsYouCard } from "../needsYouCard/needsYouCard.logic";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { readEnvironment, useEnvironmentConnected } from "../state/environments";
import { useEnvironmentScopeDenied } from "../state/session";
import { environmentThreadDetails, startComposerTurn, threadEnvironment } from "../state/threads";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import { type ActiveThread, type ReplyTarget, replyTarget, threadKeyOf } from "./home.logic";
import { refOf } from "./homeParts";
import { openThread } from "./homeState";
import { questionCardOf } from "./questionCard";

interface Reply {
  readonly text: string;
  /** The request the agent had open when the text was begun. */
  readonly forRequest: string | null;
  readonly isSending: boolean;
  readonly error: string | null;
}

/** Text typed on Home, which outlives its row. The thread's own unsent message is another. */
const emptyReply: Reply = { text: "", forRequest: null, isSending: false, error: null };
const repliesAtom = Atom.make<Readonly<Record<string, Reply>>>({}).pipe(Atom.keepAlive);

/** Commands the message box runs itself, which would reach the agent as plain text from here. */
const isForMessageBox = (text: string) =>
  isClearComposerCommand(text) ||
  isForkComposerCommand(text) ||
  parseCodexFeedbackCommand(text) !== null ||
  parseSideChatCommand(text) !== null ||
  isUsageLimitsCommand(text);

export function AgentReply(props: {
  readonly item: ActiveThread;
  readonly requests: PendingThreadRequests | null;
}) {
  const { item, requests } = props;
  const { thread, ended } = item;
  const gt = useGT();
  const m = useMessages();
  const router = useRouter();
  const reasonId = useId();
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const [status, setStatus] = useState<string | null>(null);
  const threadRef = refOf(thread);
  const key = threadKeyOf(thread);
  const reply = useAtomValue(repliesAtom, (all) => all[key] ?? emptyReply);
  const isConnected = useEnvironmentConnected(thread.environmentId);
  const isDenied = useEnvironmentScopeDenied(thread.environmentId, AuthOrchestrationOperateScope);
  const card = questionCardOf(item, requests, m);
  const typedRequestId = card?.content.typed
    ? (thread.source.pendingRuntimeRequest?.id ?? null)
    : null;
  const target = requests === null ? null : replyTarget(requests, typedRequestId);
  const deliver = useDelivery();

  const update = (change: Partial<Reply>) =>
    appAtomRegistry.update(repliesAtom, (all) => {
      const next = { ...(all[key] ?? emptyReply), ...change };
      if (next.text || next.isSending || next.error) return { ...all, [key]: next };
      return Object.fromEntries(Object.entries(all).filter(([other]) => other !== key));
    });
  const reason = isDenied
    ? gt`This connection cannot change threads.`
    : isConnected
      ? null
      : gt`Not connected. You can reply once the connection is back.`;

  /** Why the text cannot go out as it stands, or null when it can. */
  const holdBack = (text: string, forRequest: string | null): string | null => {
    if (reason !== null) return reason;
    if (target === null) return gt`This thread is still loading. Send again in a moment.`;
    if (target.kind === "chat") return gt`Open the chat to answer this question.`;
    if (target.kind === "redirect" && (requests?.approvals.length ?? 0) > 1) {
      return gt`Open the chat to review all pending approvals before redirecting.`;
    }
    if (target.kind !== "answer" && isForMessageBox(text)) {
      return gt`This command only works in the chat.`;
    }
    if (forRequest === target.requestId) return null;
    switch (target.kind) {
      case "answer":
        return gt`It asked a question while you were typing. Send again to answer with this text.`;
      case "message":
        return gt`It no longer waits for this answer. Send again to send it as a message.`;
      default:
        return gt`It asked for approval while you were typing. Send again to decline it and send this.`;
    }
  };

  const submit = async () => {
    const { text, forRequest, isSending } = appAtomRegistry.get(repliesAtom)[key] ?? emptyReply;
    if (text.trim() === "" || isSending) return;
    const heldBack = holdBack(text, forRequest);
    if (heldBack !== null || target === null || requests === null) {
      setStatus(heldBack === reason ? null : heldBack);
      update({
        error: null,
        ...(target === null || target.kind === "chat" ? {} : { forRequest: target.requestId }),
      });
      return;
    }
    setStatus(null);
    update({ isSending: true, error: null });
    // Drain queued subscription work before comparing the rendered request with live state.
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    if (
      !boxRef.current ||
      readEnvironment(thread.environmentId)?.connection.phase !== "connected" ||
      appAtomRegistry.get(repliesAtom)[key]?.text !== text ||
      appAtomRegistry.get(environmentThreadDetails.pendingRequestsAtom(threadRef)) !== requests
    ) {
      update({ isSending: false });
      setStatus(gt`The request or reply changed. Review it before sending again.`);
      return;
    }
    const outcome = await deliver({ thread, target, requests, card, text: text.trim() });
    if (outcome._tag === "sent") {
      const now = appAtomRegistry.get(repliesAtom)[key]?.text ?? "";
      // What was typed while it went out is the start of the next message.
      const rest = now.startsWith(text) ? now.slice(text.length).trimStart() : now;
      update({ isSending: false, text: rest, forRequest: null });
      setStatus(gt`Sent`);
      return;
    }
    if (outcome._tag === "asked") {
      update({
        isSending: false,
        forRequest: outcome.requestId,
      });
      setStatus(gt`It asked for another approval. Send again to decline that too.`);
      return;
    }
    const error = outcome.error ?? gt`Your reply was not sent. Try again.`;
    update({
      isSending: false,
      error,
      ...(outcome.declined ? { forRequest: null } : {}),
    });
    if (boxRef.current === null) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Your reply to ${{ title: thread.title }} was not sent`,
          description: error,
        }),
      );
    }
  };

  const placeholder =
    target?.kind === "feedback"
      ? gt`Send feedback to decline this request`
      : target?.kind === "redirect"
        ? gt`Send a message to decline and redirect the agent`
        : target?.kind === "answer"
          ? card && card.content.actions.length > 0
            ? gt`Or type your own answer`
            : gt`Type your answer`
          : gt`Reply to this agent`;
  return (
    <div className="relative flex flex-col gap-1.5">
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex min-w-0 flex-1 basis-60 items-end gap-1">
          <Textarea
            ref={boxRef}
            rows={1}
            className="[&_textarea]:resize-none"
            aria-label={gt`Reply to ${{ title: thread.title }}`}
            aria-describedby={reason === null ? undefined : reasonId}
            placeholder={placeholder}
            value={reply.text}
            // Turning it off with text inside would drop the focus and seem to lose the text.
            disabled={isDenied && reply.text === ""}
            onChange={(event) => {
              const text = event.target.value;
              setStatus(null);
              update({
                text,
                error: null,
                ...(reply.text.trim() === "" ? { forRequest: target?.requestId ?? null } : {}),
              });
            }}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.shiftKey) return;
              // Enter here picks a word in an input method, whose last key some browsers report late.
              if (event.nativeEvent.isComposing || event.keyCode === 229) return;
              event.preventDefault();
              void submit();
            }}
          />
          <Button
            size="icon"
            variant="ghost"
            aria-label={gt`Send reply`}
            disabled={reply.text.trim() === "" || reply.isSending || reason !== null}
            onClick={() => void submit()}
          >
            <SendIcon aria-hidden />
          </Button>
        </div>
        <Button variant="outline" onClick={() => openThread(router, threadRef)}>
          <T context="button, opens the thread's chat">Open chat</T>
        </Button>
        {ended || isDenied ? null : <StopButton thread={thread} isConnected={isConnected} />}
      </div>
      {reason === null ? null : (
        <p id={reasonId} className="text-muted-foreground text-sm">
          {reason}
        </p>
      )}
      <p role="status" className="text-muted-foreground text-sm empty:absolute">
        {reply.isSending ? gt`Sending` : status}
      </p>
      {reply.error === null ? null : (
        <p role="alert" className="wrap-anywhere text-destructive-foreground text-sm">
          {reply.error}
        </p>
      )}
    </div>
  );
}

function StopButton(props: {
  readonly thread: EnvironmentThreadShell;
  readonly isConnected: boolean;
}) {
  const threadRef = refOf(props.thread);
  const { stop } = useSidebarThreadWorkActions();
  const isStopping =
    useAtomValue(environmentThreadDetails.runStopAtom(threadRef))?.state === "stopping";
  return (
    <Button
      variant="ghost-muted"
      disabled={!props.isConnected}
      aria-disabled={isStopping || undefined}
      onClick={() => {
        if (!isStopping) void stop(threadRef);
      }}
    >
      {isStopping ? <T>Stopping</T> : <T context="button, stops the agent">Stop</T>}
    </Button>
  );
}

type Outcome =
  | { readonly _tag: "sent" }
  /** Another approval came up while the first ones were declined. */
  | { readonly _tag: "asked"; readonly requestId: string }
  | { readonly _tag: "failed"; readonly error: string | null; readonly declined: boolean };

/** Sends text as the thread's own message box does: as an answer, as feedback or as a message. */
function useDelivery() {
  const m = useMessages();
  const quiet = { reportFailure: false };
  const startTurn = useOrchestrationCommand(startComposerTurn, quiet);
  const respondToApproval = useOrchestrationCommand(threadEnvironment.respondToApproval, quiet);
  const respondToUserInput = useOrchestrationCommand(threadEnvironment.respondToUserInput, quiet);
  return async (input: {
    readonly thread: EnvironmentThreadShell;
    readonly target: ReplyTarget;
    readonly requests: PendingThreadRequests;
    readonly card: NeedsYouCard | null;
    readonly text: string;
  }): Promise<Outcome> => {
    const { thread, target, requests, text } = input;
    const { environmentId, id: threadId } = thread;
    const settle = (result: AtomCommandResult<unknown, unknown>, declined = false): Outcome =>
      result._tag === "Success"
        ? { _tag: "sent" }
        : {
            _tag: "failed",
            error: isAtomCommandInterrupted(result)
              ? null
              : thrownErrorMessage(squashAtomCommandFailure(result), m),
            declined,
          };
    if (target.kind === "answer") {
      const answer = input.card?.answer("answer", text);
      if (answer?.type !== "question") return { _tag: "failed", error: null, declined: false };
      const { requestId, answers } = answer;
      return settle(
        await respondToUserInput({ environmentId, input: { threadId, requestId, answers } }),
      );
    }
    const { approvals } = requests;
    const key = threadKeyOf(thread);
    const freshArm = readFreshSessionArm(key);
    if (approvals.length > 0) {
      const results: AtomCommandResult<unknown, unknown>[] = [];
      const respond: Parameters<typeof declinePendingApprovals>[1] = async (
        requestId,
        decision,
        feedback,
      ) => {
        const result = await respondToApproval({
          environmentId,
          input: {
            threadId,
            requestId,
            decision,
            ...(feedback === undefined ? {} : { feedback }),
          },
        });
        results.push(result);
        return result;
      };
      const approval = approvals.find((entry) => entry.requestId === target.requestId);
      const done =
        target.kind === "feedback" && approval
          ? await sendApprovalFeedback(approval, text, respond)
          : await declinePendingApprovals(approvals, respond);
      const last = results.at(-1);
      if (!done) return last ? settle(last) : { _tag: "failed", error: null, declined: false };
      if (target.kind === "feedback") return { _tag: "sent" };
      const latest = appAtomRegistry.get(
        environmentThreadDetails.pendingRequestsAtom(refOf(thread)),
      );
      if (!latest || latest.userInputs.length > 0) {
        return { _tag: "failed", error: null, declined: true };
      }
      const added = latest.approvals.find(
        ({ requestId }) => !approvals.some((old) => old.requestId === requestId),
      );
      if (added) return { _tag: "asked", requestId: added.requestId };
    }
    const { modelSelection, runtimeMode, interactionMode } = thread;
    const status = thread.latestRun?.status;
    const outcome = settle(
      await startTurn({
        environmentId,
        input: {
          threadId,
          message: { messageId: newMessageId(), role: "user", text, attachments: [] },
          modelSelection,
          runtimeMode,
          interactionMode,
          dispatchMode: status === "preparing" || status === "starting" ? "queue" : "auto",
          ...(freshArm === undefined ? {} : { freshContext: true }),
        },
      }),
      approvals.length > 0,
    );
    if (outcome._tag === "sent" && freshArm !== undefined) disarmFreshSession(key, freshArm);
    return outcome;
  };
}
