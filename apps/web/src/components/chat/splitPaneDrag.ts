import type { ScopedThreadRef } from "@t3tools/contracts/environment";

import { SidebarPointerSensor } from "../Sidebar.pointer";
import {
  dropThreadContext,
  endThreadContextDrag,
  moveThreadContextDrag,
} from "./threadContextDrag";

/** Drags a pane by its header to another place in the split. */
export function startSplitPaneDrag(event: PointerEvent, thread: ScopedThreadRef, title: string) {
  if (!event.isPrimary || event.button !== 0) return;
  const dragged = [{ ...thread, title, movesPane: true }];
  return new SidebarPointerSensor({
    event,
    active: `${thread.environmentId}:${thread.threadId}`,
    options: {
      distance: 6,
      touchNone: true,
      onAttach: () => {},
      onFinish: endThreadContextDrag,
      onDrop: (point) => dropThreadContext(point, dragged),
    },
    onStart: () => {},
    onMove: (point) => moveThreadContextDrag(point, { title, count: 1 }, dragged),
    onPending: () => {},
    onAbort: () => {},
    onCancel: () => {},
    onEnd: () => {},
  });
}
