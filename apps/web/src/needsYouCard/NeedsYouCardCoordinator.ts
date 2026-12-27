import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  type AtomCommand,
  isAtomCommandInterrupted,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { lastReplyAtom } from "./lastReply";
import type { PendingThreadRequests } from "@t3tools/client-runtime/state/thread-requests";
import { AuthOrchestrationOperateScope, AuthTerminalOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { AnyRouter } from "@tanstack/react-router";
import * as Atom from "effect/reactivity/Atom";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { getMessages, msg } from "gt-react";

import type { MessageResolver } from "../i18n/messages";
import { resolveThreadOpenRoute } from "../lib/sideChatPane";
import { newMessageId, randomUUID } from "../lib/utils";
import { primaryEnvironmentIdAtom } from "../state/primaryEnvironment";
import { environmentProjects } from "../state/projects";
import { serverEnvironment } from "../state/server";
import { environmentSession, sessionHasScope } from "../state/session";
import { liveShellEnvironmentIdsAtom } from "../state/shell";
import { terminalEnvironment } from "../state/terminal";
import {
  environmentThreadDetails,
  environmentThreadShells,
  threadEnvironment,
} from "../state/threads";
import { focusedThreadPopout, revealThreadPopout } from "../threadPopoutStore";
import { DEFAULT_INTERACTION_MODE } from "../types";
import {
  buildNeedsYouCard,
  type CardAnswer,
  collectNeedsYouItems,
  createNeedsYouDeck,
  type NeedsYouCard,
  type NeedsYouItem,
} from "./needsYouCard.logic";
import {
  needsYouHelperFolder,
  readNeedsYouCardEnabled,
  subscribeNeedsYouCardEnabled,
  useNeedsYouCardStatus,
} from "./needsYouCardSetting";
import { type HelperEvent, type NeedsYouHelper, startNeedsYouHelper } from "./needsYouHelper";

// Long enough to pass through T3 Code between two other windows without a card flashing up.
const AWAY_DELAY_MS = 1_000;
const DETAILS_TIMEOUT_MS = 4_000;
const RESTART_DELAYS_MS = [2_000, 10_000, 30_000];
/** This computer's own server, once it is connected and lets this page use its terminal. */
const launchEnvironmentAtom = Atom.make((get) => {
  const environmentId = get(primaryEnvironmentIdAtom);
  if (environmentId === null || !get(liveShellEnvironmentIdsAtom).has(environmentId)) return null;
  const session = get(environmentSession.sessionStateAtom(environmentId));
  const os = get(serverEnvironment.configValueAtom(environmentId))?.environment.platform.os;
  // A WSL server's terminal cannot be relied on to start a Windows program.
  return os === "windows" && sessionHasScope(session, AuthTerminalOperateScope)
    ? environmentId
    : null;
}).pipe(Atom.withLabel("web-needs-you-card-environment"));
/** An answer the server took but has not shown as resolved yet. */
const ANSWERED_GRACE_MS = 30_000;

const userIsHere = () => document.hasFocus() || focusedThreadPopout() !== undefined;

/** The theme's colours as plain hex, whatever notation the theme uses. */
function themeColors(): Record<string, string> {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (context === null) return {};
  const probe = document.createElement("span");
  document.body.append(probe);
  const hex = (variable: string, under?: string) => {
    context.clearRect(0, 0, 1, 1);
    // A translucent theme colour is mixed with what lies under it.
    for (const name of under === undefined ? [variable] : [under, variable]) {
      probe.style.color = `var(${name})`;
      context.fillStyle = getComputedStyle(probe).color;
      context.fillRect(0, 0, 1, 1);
    }
    const [red = 0, green = 0, blue = 0] = context.getImageData(0, 0, 1, 1).data;
    return `#${[red, green, blue].map((part) => part.toString(16).padStart(2, "0")).join("")}`;
  };
  const colors = {
    bg: hex("--popover", "--background"),
    fg: hex("--popover-foreground"),
    muted: hex("--muted-foreground", "--popover"),
    line: hex("--border", "--popover"),
    box: hex("--muted", "--popover"),
    primary: hex("--primary"),
    onPrimary: hex("--primary-foreground", "--primary"),
    status: hex("--warning-foreground", "--popover"),
  };
  probe.remove();
  return colors;
}

/**
 * Shows what waits on the user in a small always-on-top card while they work in another app, and
 * carries out what they click there. The card is a separate program, since a page cannot draw over
 * other apps; it runs only while the setting is on.
 */
export function startNeedsYouCard(
  registry: AtomRegistry.AtomRegistry,
  router: AnyRouter,
): () => void {
  let stop: (() => void) | null = null;
  const sync = () => {
    const enabled = readNeedsYouCardEnabled();
    if (enabled && stop === null) stop = run(registry, router);
    else if (!enabled && stop !== null) {
      stop();
      stop = null;
    }
  };
  const unsubscribe = subscribeNeedsYouCardEnabled(sync);
  sync();
  return () => {
    unsubscribe();
    stop?.();
    stop = null;
  };
}

function run(registry: AtomRegistry.AtomRegistry, router: AnyRouter): () => void {
  const setStatus = (status: "off" | "starting" | "on" | "failed") =>
    useNeedsYouCardStatus.setState({ status });
  const since = Date.now();
  const deck = createNeedsYouDeck();
  const answered = new Map<string, number>();
  const errors = new Map<string, string>();
  const stopping = new AbortController();
  let helper: NeedsYouHelper | null = null;
  let starting = false;
  let failures = 0;
  let m: MessageResolver | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let restart: ReturnType<typeof setTimeout> | undefined;
  let awaySince = userIsHere() ? null : Date.now();
  let shown: {
    readonly id: string;
    readonly content: string;
    readonly item: NeedsYouItem;
    readonly card: NeedsYouCard;
    readonly keys: ReadonlyArray<string>;
  } | null = null;
  let sent = "null";
  let cards = 0;
  let details: {
    readonly key: string;
    readonly from: number;
    readonly stop: () => void;
    requests: PendingThreadRequests | null;
    reply: string | null;
  } | null = null;

  const canOperate = (environmentId: EnvironmentId) =>
    sessionHasScope(
      registry.get(environmentSession.sessionStateAtom(environmentId)),
      AuthOrchestrationOperateScope,
    );

  const send = (card: object | null) => {
    const text = JSON.stringify(card);
    if (helper === null || text === sent) return;
    sent = text;
    void helper.show(card).then((taken) => {
      // Sent again on the next look, unless something newer went out meanwhile.
      if (!taken && sent === text) sent = "";
    });
  };

  // Details of the one item on the card, so nothing else is loaded in the background.
  const watchDetails = (wanted: NeedsYouItem | null) => {
    if (details?.key === wanted?.key) return;
    details?.stop();
    details = null;
    if (wanted === null) return;
    const next = {
      key: wanted.key,
      from: Date.now(),
      requests: null as PendingThreadRequests | null,
      reply: null as string | null,
      stop: () => {},
    };
    details = next;
    const stopRequests = registry.subscribe(
      environmentThreadDetails.pendingRequestsAtom(wanted.threadRef),
      (requests) => {
        next.requests = requests;
        if (details === next) look();
      },
      { immediate: true },
    );
    const stopReply = registry.subscribe(
      lastReplyAtom(wanted.threadRef),
      (reply) => {
        next.reply = reply;
        if (details === next) look();
      },
      { immediate: true },
    );
    next.stop = () => {
      stopRequests();
      stopReply();
    };
  };
  const detailsLoaded = (item: NeedsYouItem) =>
    details?.reply != null &&
    (item.kind === "approval"
      ? (details.requests?.approvals.length ?? 0) > 0
      : item.kind === "question"
        ? (details.requests?.userInputs.length ?? 0) > 0
        : true);

  let looking = false;
  let again = false;
  const look = () => {
    // Watching an item's details reports them at once, from inside this function.
    if (looking) {
      again = true;
      return;
    }
    looking = true;
    do {
      again = false;
      update();
    } while (again);
    looking = false;
  };
  const lookIn = (ms: number) => {
    clearTimeout(timer);
    timer = setTimeout(look, ms);
  };

  const update = () => {
    clearTimeout(timer);
    if (helper === null || m === null || stopping.signal.aborted) return;
    const now = Date.now();
    if (userIsHere()) awaySince = null;
    else awaySince ??= now;
    if (awaySince === null || now - awaySince < AWAY_DELAY_MS) {
      shown = null;
      watchDetails(null);
      send(null);
      if (awaySince !== null) lookIn(AWAY_DELAY_MS - (now - awaySince));
      return;
    }
    const waiting = collectNeedsYouItems(
      registry.get(environmentThreadShells.navigationThreadShellsAtom),
      { since, now },
    );
    for (const [key, at] of answered) {
      if (now - at > ANSWERED_GRACE_MS || !waiting.some((item) => item.key === key))
        answered.delete(key);
    }
    const place = deck.current(
      waiting.filter((item) => !answered.has(item.key)),
      now,
    );
    const wake = Math.min(
      ...[
        deck.nextReminder(now),
        ...[...answered.values()].map((at) => at + ANSWERED_GRACE_MS + 1),
      ].filter((at) => at !== null),
    );
    if (Number.isFinite(wake)) lookIn(wake - now);
    watchDetails(place?.item ?? null);
    if (place === null) {
      shown = null;
      send(null);
      return;
    }
    const { item } = place;
    if (!detailsLoaded(item)) {
      const left = (details?.from ?? now) + DETAILS_TIMEOUT_MS - now;
      if (left > 0) {
        // Keep the card for this item if it is up; otherwise wait rather than show a half-empty one.
        if (shown?.item.key !== item.key) send(null);
        lookIn(left);
        return;
      }
    }
    const project = registry
      .get(environmentProjects.projectsAtom)
      .find(
        (entry) =>
          entry.id === item.thread.projectId && entry.environmentId === item.thread.environmentId,
      );
    const card = buildNeedsYouCard({
      item,
      projectTitle: project?.title ?? null,
      requests: details?.requests ?? null,
      reply: details?.reply ?? null,
      canOperate: canOperate(item.threadRef.environmentId),
      error: errors.get(item.key) ?? null,
      m,
    });
    const content = `${item.key}${JSON.stringify(card.content)}`;
    // A new id redraws the card and restarts its guard against a click meant for the last one.
    const id = shown?.content === content ? shown.id : String((cards += 1));
    shown = { id, content, item, card, keys: place.keys };
    send({
      id,
      ...card.content,
      position: place.count > 1 ? `${place.index + 1} / ${place.count}` : null,
      colors: themeColors(),
      words: {
        more: m(msg("More options")),
        did: m(msg("What it did")),
        hideDid: m(msg("Hide what it did")),
        open: m(msg("Open chat")),
        later: m(msg("Remind me in 10 minutes")),
        dismiss: m(msg({ context: "verb, close a notification" })`Dismiss`),
        previous: m(msg("Previous")),
        next: m(msg("Next")),
        answer: m(msg("Type your own answer")),
        send: m(msg({ context: "verb, submit an answer" })`Send`),
      },
    });
  };

  const openThread = ({ threadRef, thread }: NeedsYouItem) => {
    if (revealThreadPopout(threadRef)) return;
    window.focus();
    void window.desktopBridge?.revealWindow().catch(() => undefined);
    void router.navigate({
      to: "/$environmentId/$threadId",
      params: resolveThreadOpenRoute(threadRef, thread, false),
    });
  };

  const respond = async (item: NeedsYouItem, answer: CardAnswer) => {
    const { environmentId, threadId } = item.threadRef;
    const call = <W, A, E>(command: AtomCommand<W, A, E>, value: W) =>
      runAtomCommand(registry, command, value, { reportFailure: false });
    answered.set(item.key, Date.now());
    errors.delete(item.key);
    const result =
      answer.type === "approval"
        ? await call(threadEnvironment.respondToApproval, {
            environmentId,
            input: { threadId, requestId: answer.requestId, decision: answer.decision },
          })
        : answer.type === "question"
          ? await call(threadEnvironment.respondToUserInput, {
              environmentId,
              input: { threadId, requestId: answer.requestId, answers: answer.answers },
            })
          : await call(threadEnvironment.startTurn, {
              environmentId,
              input: {
                threadId,
                message: {
                  messageId: newMessageId(),
                  role: "user",
                  // oxlint-disable-next-line t3code/no-untranslated-copy -- The agent reads this, not the user.
                  text: "Continue",
                  attachments: [],
                },
                runtimeMode: item.thread.runtimeMode,
                interactionMode: DEFAULT_INTERACTION_MODE,
                dispatchMode: "auto",
              },
            });
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result) && m !== null) {
      answered.delete(item.key);
      const reason = thrownErrorMessage(squashAtomCommandFailure(result), m);
      errors.set(
        item.key,
        reason
          ? m(msg`That did not go through: ${{ reason }}`)
          : m(msg("That did not go through. Open the chat to answer.")),
      );
    }
    look();
  };

  const onEvent = (event: HelperEvent | null) => {
    // An empty answer still means the helper is alive, and is a moment to notice changed focus.
    if (event === null) return look();
    if (shown === null || event.card !== shown.id) return look();
    const { item, card, keys } = shown;
    const step = event.action === "next" ? 1 : event.action === "previous" ? -1 : 0;
    if (step !== 0) {
      deck.show(keys[(keys.indexOf(item.key) + step + keys.length) % keys.length]!);
      return look();
    }
    // The helper took the card down on this click, so the next one is always sent.
    shown = null;
    sent = "null";
    if (event.action === "open") {
      openThread(item);
      // In front of the user now; only a new ask should bring the card back.
      deck.dismiss(item.key);
    } else if (event.action === "dismiss") deck.dismiss(item.key);
    else if (event.action === "later") deck.remindLater(item.key, Date.now());
    else {
      const answer = card.answer(event.action, event.text);
      if (answer !== null) void respond(item, answer);
    }
    look();
  };

  const launch = async (environmentId: EnvironmentId, env: Record<string, string>) => {
    const session = { threadId: "needs-you-card", terminalId: `needs-you-${randomUUID()}` };
    const call = <W, A, E>(command: AtomCommand<W, A, E>, value: W) =>
      runAtomCommand(registry, command, value, { reportFailure: false });
    const opened = await call(terminalEnvironment.open, {
      environmentId,
      input: { ...session, cwd: needsYouHelperFolder, cols: 120, rows: 30, env },
    });
    const wrote =
      opened._tag === "Success" &&
      (await call(terminalEnvironment.write, {
        environmentId,
        input: { ...session, data: ".\\NeedsYou.exe\r" },
      }));
    return {
      ok: wrote !== false && wrote._tag === "Success",
      // The program outlives the terminal that started it.
      close: () =>
        void call(terminalEnvironment.close, {
          environmentId,
          input: { ...session, deleteHistory: true },
        }),
    };
  };

  const start = async () => {
    if (starting || helper !== null || stopping.signal.aborted) return;
    const environmentId = registry.get(launchEnvironmentAtom);
    if (environmentId === null) {
      failures = 0;
      return;
    }
    starting = true;
    let close = () => {};
    m ??= await getMessages();
    const next = await startNeedsYouHelper({
      launch: async (env) => {
        const terminal = await launch(environmentId, env);
        close = terminal.close;
        return terminal.ok;
      },
      launched: () => close(),
      onEvent: (event) => {
        failures = 0;
        onEvent(event);
      },
      onDown: () => {
        helper = null;
        shown = null;
        retry();
      },
      signal: stopping.signal,
    });
    starting = false;
    if (stopping.signal.aborted) return;
    if (next === null) return retry();
    helper = next;
    sent = "null";
    setStatus("on");
    look();
  };
  const retry = () => {
    const delay = RESTART_DELAYS_MS[failures];
    failures += 1;
    if (delay === undefined) return setStatus("failed");
    setStatus("starting");
    clearTimeout(restart);
    restart = setTimeout(() => void start(), delay);
  };

  const onFocus = () => look();
  window.addEventListener("focus", onFocus);
  window.addEventListener("blur", onFocus);
  const maybeStart = () => {
    if (failures === 0) void start();
  };
  const unsubscribe = [
    registry.subscribe(environmentThreadShells.navigationThreadShellsAtom, look),
    registry.subscribe(launchEnvironmentAtom, maybeStart),
  ];
  setStatus("starting");
  void start();

  return () => {
    stopping.abort();
    clearTimeout(timer);
    clearTimeout(restart);
    window.removeEventListener("focus", onFocus);
    window.removeEventListener("blur", onFocus);
    for (const off of unsubscribe) off();
    details?.stop();
    helper?.stop();
    helper = null;
    setStatus("off");
  };
}
