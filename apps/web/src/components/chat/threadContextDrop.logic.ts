import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { threadContextRecord } from "@t3tools/shared/composerContextReferences";

export type ThreadContextDropRef = ScopedThreadRef & {
  readonly title?: string;
  readonly splitEligible?: boolean;
  /** A pane dragged by its header only moves; it is never attached to a message. */
  readonly movesPane?: boolean;
};

export function droppedThreadContextRecord(
  ref: ThreadContextDropRef,
  shell: { readonly title: string } | null,
) {
  const title = ref.title ?? shell?.title;
  return title === undefined ? null : threadContextRecord(ref, title);
}
