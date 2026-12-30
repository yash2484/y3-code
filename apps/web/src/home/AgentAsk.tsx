import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  type AtomCommandResult,
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  fullAccessOverrideExplanation,
  type PendingThreadRequests,
  PUSH_HOOKS_APPROVAL_QUESTION,
  type ThreadPendingApproval,
} from "@t3tools/client-runtime/state/thread-requests";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { T, useGT, useMessages } from "gt-react";
import { type ReactNode, type RefObject, useRef, useState } from "react";

import { ApprovalText } from "../components/chat/ApprovalText";
import { ComposerPendingApprovalActions } from "../components/chat/ComposerPendingApprovalActions";
import { PushHooksApprovalDetails } from "../components/chat/PushHooksApprovalDetails";
import { cn } from "../lib/utils";
import { APPROVAL_QUESTION, type NeedsYouCard } from "../needsYouCard/needsYouCard.logic";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { readEnvironment, useEnvironmentConnected } from "../state/environments";
import { useEnvironmentScope } from "../state/session";
import { environmentThreadDetails, threadEnvironment } from "../state/threads";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import { type ActiveThread, oldestFirst } from "./home.logic";
import { FOCUS_RING, refOf, ROW_HOVER } from "./homeParts";
import { questionCardOf } from "./questionCard";

/** What the agent is stopped at, with the answers it takes from here. */
export function AgentAsk(props: {
  readonly item: ActiveThread;
  readonly requests: PendingThreadRequests | null;
  /** Whether an answer in words can be given beside this. */
  readonly hasReplyBox?: boolean;
  /** Runs once an answer was sent and the focus was on the buttons that sent it, or nowhere. */
  readonly onAnswered?: () => void;
}) {
  const { item, requests } = props;
  const m = useMessages();
  const threadRef = refOf(item.thread);
  if (item.waiting?.kind === "other") {
    return (
      <Ask>
        <T>Open the chat to see what it needs</T>
      </Ask>
    );
  }
  const [question] = oldestFirst(requests?.userInputs ?? []);
  if (question) {
    const card = questionCardOf(item, requests, m);
    return card && (props.hasReplyBox || card.content.actions.length > 0) ? (
      <Question
        key={question.requestId}
        card={card}
        threadRef={threadRef}
        onAnswered={props.onAnswered}
      />
    ) : (
      <Ask title={question.questions.length === 1 ? question.questions[0]!.question : undefined}>
        <T>Open the chat to answer</T>
      </Ask>
    );
  }
  const [approval] = oldestFirst(requests?.approvals ?? []);
  return approval ? (
    <Approval
      key={approval.requestId}
      approval={approval}
      threadRef={threadRef}
      onAnswered={props.onAnswered}
    />
  ) : null;
}

const Ask = (props: {
  readonly title?: ReactNode;
  readonly children?: ReactNode;
  /** The answers and what came of them, which stay in view where the height is limited. */
  readonly answers?: ReactNode;
  readonly ref?: RefObject<HTMLElement | null>;
}) => (
  <section
    ref={props.ref}
    className="flex min-h-0 min-w-0 max-w-prose flex-col items-start gap-2 text-sm *:max-w-full @2xl:col-span-full"
  >
    <div
      data-agent-request
      className="flex min-h-0 flex-col items-start gap-2 overflow-y-auto *:max-w-full"
    >
      {props.title ? <h3 className="wrap-anywhere font-medium">{props.title}</h3> : null}
      {props.children}
    </div>
    {props.answers}
  </section>
);

/** Whether this client can answer the agent now. The reply box says why when it cannot. */
const useCanAnswer = (threadRef: ScopedThreadRef) => {
  const canOperate = useEnvironmentScope(threadRef.environmentId, AuthOrchestrationOperateScope);
  return useEnvironmentConnected(threadRef.environmentId) && canOperate;
};

function useAnswer(
  threadRef: ScopedThreadRef,
  fallback: string,
  onAnswered: (() => void) | undefined,
) {
  const m = useMessages();
  const gt = useGT();
  const busy = useRef(false);
  const sectionRef = useRef<HTMLElement>(null);
  const [isSending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async (
    requestId: string,
    request: () => Promise<AtomCommandResult<unknown, unknown>>,
  ) => {
    if (busy.current) return;
    busy.current = true;
    setSending(true);
    setError(null);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    const pending = appAtomRegistry.get(environmentThreadDetails.pendingRequestsAtom(threadRef));
    const current =
      oldestFirst(pending?.userInputs ?? [])[0] ?? oldestFirst(pending?.approvals ?? [])[0];
    if (
      !sectionRef.current ||
      current?.requestId !== requestId ||
      readEnvironment(threadRef.environmentId)?.connection.phase !== "connected"
    ) {
      busy.current = false;
      setSending(false);
      setError(gt`The request changed. Review it before answering.`);
      return;
    }
    const result = await request();
    busy.current = false;
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      setError(thrownErrorMessage(squashAtomCommandFailure(result), m) ?? fallback);
    }
    setSending(false);
    // The buttons were off while it was sent and leave once it is answered, so they cannot keep
    // the focus. Text the user has begun meanwhile does.
    const focused = document.activeElement;
    if (focused === null || focused === document.body || sectionRef.current?.contains(focused)) {
      onAnswered?.();
    }
    return result;
  };
  return { sectionRef, isSending, error, send };
}

function Approval(props: {
  readonly approval: ThreadPendingApproval;
  readonly threadRef: ScopedThreadRef;
  readonly onAnswered: (() => void) | undefined;
}) {
  const { approval, threadRef } = props;
  const { environmentId, threadId } = threadRef;
  const gt = useGT();
  const m = useMessages();
  const canAnswer = useCanAnswer(threadRef);
  const respond = useOrchestrationCommand(threadEnvironment.respondToApproval, {
    reportFailure: false,
  });
  const { sectionRef, isSending, error, send } = useAnswer(
    threadRef,
    gt`Failed to submit approval decision.`,
    props.onAnswered,
  );
  return (
    <Ask
      ref={sectionRef}
      title={m(
        approval.pushHooks ? PUSH_HOOKS_APPROVAL_QUESTION : APPROVAL_QUESTION[approval.requestKind],
      )}
      answers={
        <>
          <div className="flex shrink-0 flex-wrap gap-2">
            <ComposerPendingApprovalActions
              environmentId={environmentId}
              requestId={approval.requestId}
              isResponding={isSending}
              canRespond={approval.responseCapability === "live"}
              disabled={!canAnswer}
              options={approval.options}
              onRespondToApproval={(requestId, decision) =>
                send(requestId, () =>
                  respond({ environmentId, input: { threadId, requestId, decision } }),
                )
              }
            />
          </div>
          <Failure text={error} />
        </>
      }
    >
      {approval.pushHooks ? (
        <PushHooksApprovalDetails pushHooks={approval.pushHooks} />
      ) : (
        <div>
          <ApprovalText text={approval.detail || approval.requestKind} />
        </div>
      )}
      {approval.appName ? <p className="text-muted-foreground">{approval.appName}</p> : null}
      {approval.responseCapability !== "live" ? (
        <p className="text-warning-foreground">
          <T>Provider process is gone. Interrupt or restart the run to respond.</T>
        </p>
      ) : null}
      {approval.reason ? (
        <p className="wrap-anywhere text-muted-foreground">{approval.reason}</p>
      ) : null}
      {approval.fullAccessOverride ? (
        <p className="text-muted-foreground">
          {fullAccessOverrideExplanation(approval.fullAccessOverride, m)}
        </p>
      ) : null}
    </Ask>
  );
}

function Question(props: {
  readonly card: NeedsYouCard;
  readonly threadRef: ScopedThreadRef;
  readonly onAnswered: (() => void) | undefined;
}) {
  const { card, threadRef } = props;
  const { environmentId, threadId } = threadRef;
  const gt = useGT();
  const canAnswer = useCanAnswer(threadRef);
  const respond = useOrchestrationCommand(threadEnvironment.respondToUserInput, {
    reportFailure: false,
  });
  const { sectionRef, isSending, error, send } = useAnswer(
    threadRef,
    gt`Could not send the answer.`,
    props.onAnswered,
  );
  const { ask, actions } = card.content;
  return (
    <Ask
      ref={sectionRef}
      title={ask}
      answers={
        <>
          {actions.length > 0 ? (
            <ul className="flex min-h-9 w-full shrink-[9999] flex-col gap-1.5 overflow-y-auto">
              {actions.map(({ id, label, detail }) => (
                <li key={id}>
                  <button
                    type="button"
                    disabled={!canAnswer || isSending}
                    className={cn(
                      "wrap-anywhere w-full rounded-lg border border-foreground/10 px-3 py-2 text-start disabled:pointer-events-none disabled:opacity-64",
                      FOCUS_RING,
                      ROW_HOVER,
                    )}
                    onClick={() => {
                      const answer = card.answer(id, null);
                      if (answer?.type !== "question") return;
                      const { requestId, answers } = answer;
                      void send(requestId, () =>
                        respond({ environmentId, input: { threadId, requestId, answers } }),
                      );
                    }}
                  >
                    {label}
                    {detail && detail !== label ? (
                      <span className="block text-muted-foreground">{detail}</span>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <Failure text={error} />
        </>
      }
    />
  );
}

const Failure = ({ text }: { readonly text: string | null }) =>
  text === null ? null : (
    <p
      role="alert"
      data-agent-notice
      className="wrap-anywhere max-h-[5lh] min-h-lh shrink-[9999] overflow-y-auto text-destructive-foreground"
    >
      {text}
    </p>
  );
