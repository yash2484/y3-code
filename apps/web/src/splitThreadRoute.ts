import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { AnyRouter, useNavigate } from "@tanstack/react-router";

import { useComposerDraftStore } from "./composerDraftStore";
import { readThreadShell } from "./state/entities";
import { buildThreadRouteParams } from "./threadRoutes";

/** Opens a split's thread, which is still a draft until its first message is sent. */
export function openSplitThread(
  navigate: ReturnType<typeof useNavigate>,
  ref: ScopedThreadRef,
  options: { readonly replace?: boolean } = {},
) {
  const drafts = useComposerDraftStore.getState();
  const draftId = readThreadShell(ref) === null ? drafts.getDraftIdByRef(ref) : null;
  if (draftId !== null && drafts.getDraftSession(draftId)?.promotedTo == null) {
    return navigate({ to: "/draft/$draftId", params: { draftId }, ...options });
  }
  return navigate({
    to: "/$environmentId/$threadId",
    params: buildThreadRouteParams(ref),
    ...options,
  });
}

const LAUNCH_MS = 15_000;
const LAUNCH_REOPENS = 3;

/**
 * Brings back the split that was open when the app closed. The first page opens an empty draft once
 * its projects load, which can be after this, so the split is opened again until the user acts.
 */
export function openLaunchThread(
  router: AnyRouter,
  navigate: ReturnType<typeof useNavigate>,
  ref: ScopedThreadRef,
) {
  const isFirstPage = () => /^\/(draft\/|$)/.test(router.state.location.pathname);
  if (!isFirstPage()) return;
  let reopens = 0;
  const open = () => void openSplitThread(navigate, ref, { replace: true });
  const unsubscribe = router.subscribe("onResolved", () => {
    if (!isFirstPage()) return;
    reopens += 1;
    if (reopens > LAUNCH_REOPENS) stop();
    else open();
  });
  const stop = () => {
    unsubscribe();
    window.clearTimeout(timer);
    window.removeEventListener("pointerdown", stop, true);
    window.removeEventListener("keydown", stop, true);
  };
  const timer = window.setTimeout(stop, LAUNCH_MS);
  window.addEventListener("pointerdown", stop, true);
  window.addEventListener("keydown", stop, true);
  open();
}
