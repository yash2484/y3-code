import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import type { Editor } from "@tiptap/react";
import { Component, type RefObject } from "react";

import { isInSplit } from "../../threadSplitStore";

const SCROLLER = ".messages-timeline-scroll";
const PICTURE = "data-split-picture";
const COMPOSER = '[data-workspace-area="composer"] [contenteditable="true"]';
/** A chat that takes longer than this to show has something to say about it. */
const MAX_HOLD_MS = 1_500;

const paneIn = (grid: HTMLElement | null, key: string) =>
  grid?.querySelector<HTMLElement>(`[data-split-pane="${CSS.escape(key)}"]`) ?? null;

/** A still copy of the messages a pane shows, placed where they are in it. */
function takePicture(pane: HTMLElement | null) {
  const scroller = pane?.querySelector<HTMLElement>(SCROLLER);
  if (!pane || !scroller) return null;
  const copy = scroller.cloneNode(true) as HTMLElement;
  for (const element of copy.querySelectorAll("[id], [data-timeline-row-id], iframe")) {
    if (element.namespaceURI !== "http://www.w3.org/2000/svg") element.removeAttribute("id");
    element.removeAttribute("data-timeline-row-id");
    if (element.localName === "iframe") element.remove();
  }
  // The chat's styles give the messages their side spacing only inside its canvas.
  const { paddingLeft, paddingRight } = getComputedStyle(scroller);
  Object.assign(copy.style, { paddingLeft, paddingRight });
  const picture = document.createElement("div");
  picture.style.cssText = scroller.closest<HTMLElement>("[data-chat-canvas]")?.style.cssText ?? "";
  picture.className =
    "pointer-events-none absolute z-10 overflow-hidden bg-background @container-size [&_*]:[animation:none]!";
  picture.setAttribute(PICTURE, "");
  picture.setAttribute("aria-hidden", "true");
  picture.inert = true;
  const from = pane.getBoundingClientRect();
  const box = scroller.getBoundingClientRect();
  Object.assign(picture.style, {
    left: `${box.left - from.left - pane.clientLeft}px`,
    top: `${box.top - from.top - pane.clientTop}px`,
    width: `${box.width}px`,
    height: `${box.height}px`,
  });
  picture.append(copy);
  return { picture, copy, scrollTop: scroller.scrollTop };
}

function showsMessages(pane: HTMLElement) {
  const scroller = pane.querySelector<HTMLElement>(`${SCROLLER}:not([${PICTURE}] *)`);
  if (!scroller) return false;
  const view = scroller.getBoundingClientRect();
  return [...scroller.querySelectorAll<HTMLElement>("[data-timeline-row-id]")].some((row) => {
    const box = row.getBoundingClientRect();
    return (
      box.height > 0 &&
      box.bottom > view.top &&
      box.top < view.bottom &&
      row.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    );
  });
}

function holdPicture(pane: HTMLElement, taken: NonNullable<ReturnType<typeof takePicture>>) {
  const { picture, copy, scrollTop } = taken;
  pane.append(picture);
  copy.scrollTop = scrollTop;
  const until = performance.now() + MAX_HOLD_MS;
  let framesShown = 0;
  const check = () => {
    if (!picture.isConnected) return;
    // The first rows can still move while the list measures them.
    framesShown = showsMessages(pane) ? framesShown + 1 : 0;
    if (framesShown > 1 || performance.now() > until) picture.remove();
    else requestAnimationFrame(check);
  };
  requestAnimationFrame(check);
}

/** Message boxes that got their caret here, so opening the thread does not move it to the end. */
export const caretPlacedIn = new WeakSet<Element>();

// Tiptap keeps the editor on its element.
const editorOf = (box: Element | null | undefined) =>
  (box as (Element & { readonly editor?: Editor }) | null | undefined)?.editor;

/**
 * Making another pane active builds the chat of the pane that was active again, and its messages
 * take a few frames to appear. This keeps a picture of them in place until they do, and keeps the
 * keyboard in the message box that was clicked, which the active pane's own chat replaces.
 * A class, because only `getSnapshotBeforeUpdate` sees the page before React changes it.
 */
export class SplitPaneHandover extends Component<{
  readonly activeKey: string | null;
  readonly gridRef: RefObject<HTMLElement | null>;
  /** Where the mouse is down in the grid. */
  readonly pressRef: RefObject<{ readonly left: number; readonly top: number } | null>;
}> {
  override getSnapshotBeforeUpdate(previous: Readonly<{ activeKey: string | null }>) {
    const left = previous.activeKey;
    const { activeKey, gridRef, pressRef } = this.props;
    if (left === null || activeKey === null || left === activeKey) return null;
    const leftRef = parseScopedThreadKey(left);
    const focused = paneIn(gridRef.current, activeKey)?.contains(document.activeElement) ?? false;
    const typingIn =
      focused && document.activeElement?.matches(COMPOSER) ? document.activeElement : null;
    // A press moves the caret only after the box has its focus, so its place says where to.
    const press = pressRef.current;
    const caret = press && (editorOf(typingIn)?.view.posAtCoords(press)?.pos ?? null);
    return {
      left,
      activeKey,
      wasTyping: typingIn !== null,
      caret,
      // Only a pane of the split stays on screen.
      taken: leftRef && isInSplit(leftRef) ? takePicture(paneIn(gridRef.current, left)) : null,
    };
  }

  override componentDidUpdate(
    _props: unknown,
    _state: unknown,
    snapshot: ReturnType<SplitPaneHandover["getSnapshotBeforeUpdate"]>,
  ) {
    if (!snapshot) return;
    const { left, activeKey, wasTyping, caret, taken } = snapshot;
    const grid = this.props.gridRef.current;
    const pane = paneIn(grid, left);
    if (pane && taken) holdPicture(pane, taken);
    const box = wasTyping ? paneIn(grid, activeKey)?.querySelector<HTMLElement>(COMPOSER) : null;
    box?.focus();
    if (!box || caret === null) return;
    // The box that replaces the pressed one has the same text.
    editorOf(box)?.commands.setTextSelection(caret);
    caretPlacedIn.add(box);
  }

  override render() {
    return null;
  }
}
