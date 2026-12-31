import {
  workEntriesViewedImagePaths,
  workEntryViewedImagePath,
} from "@t3tools/client-runtime/work-log/presentation";

import type { MessagesTimelineRow } from "../components/chat/MessagesTimeline.logic";
import type { WorkLogEntry } from "../session-logic";

export const THUMBS_PER_LINE = 4;

/** How many pictures get a thumbnail, and how many the last button stands for. */
export function thumbCounts(total: number): { readonly shown: number; readonly more: number } {
  return total <= THUMBS_PER_LINE + 1
    ? { shown: total, more: 0 }
    : { shown: THUMBS_PER_LINE, more: total - THUMBS_PER_LINE };
}

// A folded turn can hold hundreds of entries, and rows are rebuilt on every event.
const openedImage = new WeakMap<WorkLogEntry, boolean>();
function openedAnImage(entry: WorkLogEntry): boolean {
  const known = openedImage.get(entry);
  if (known !== undefined) return known;
  const opened = workEntryViewedImagePath(entry) !== null;
  openedImage.set(entry, opened);
  return opened;
}

/** The pictures opened in a turn, for the line it folds into. */
export function foldedViewedImages(entries: ReadonlyArray<WorkLogEntry>): string[] {
  return workEntriesViewedImagePaths(entries.filter(openedAnImage));
}

/**
 * Moves the pictures of a closed tool group onto the group's own line. An open group's entries,
 * and an entry on its own, each show the picture they opened, so nothing is left for a row below.
 */
export function placeViewedImages(rows: ReadonlyArray<MessagesTimelineRow>): MessagesTimelineRow[] {
  const placed: MessagesTimelineRow[] = [];
  for (const row of rows) {
    const line = placed.at(-1);
    if (row.kind !== "viewed-images" || line === undefined) {
      placed.push(row);
      continue;
    }
    if (line.kind !== "work-toggle" && line.kind !== "work-live" && line.kind !== "thinking") {
      continue;
    }
    // A file still being read may not exist yet.
    const viewedImages = row.images.flatMap(({ path, pending }) => (pending ? [] : [path]));
    if (viewedImages.length > 0) placed[placed.length - 1] = { ...line, viewedImages };
  }
  return placed;
}

export function sameViewedImages(a: MessagesTimelineRow, b: MessagesTimelineRow): boolean {
  const [before, after] = [a.viewedImages ?? [], b.viewedImages ?? []];
  return before.length === after.length && before.every((path, index) => path === after[index]);
}
