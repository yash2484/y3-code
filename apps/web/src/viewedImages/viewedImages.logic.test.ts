import { expect, it } from "vite-plus/test";

import type { MessagesTimelineRow } from "../components/chat/MessagesTimeline.logic";
import { placeViewedImages, thumbCounts } from "./viewedImages.logic";

const at = "2026-01-01T00:00:00.000Z";
const toggle: MessagesTimelineRow = {
  kind: "work-toggle",
  id: "toggle",
  createdAt: at,
  groupId: "group",
  hiddenCount: 2,
  expanded: false,
  summary: "Read 2 files",
  summaryKind: "read",
  hasFailure: false,
};
const work: MessagesTimelineRow = {
  kind: "work",
  id: "work",
  createdAt: at,
  groupedEntries: [],
  isExpandedToolGroup: true,
};
const images = (pending: boolean): MessagesTimelineRow => ({
  kind: "viewed-images",
  id: "images",
  createdAt: at,
  images: [
    { path: "/a.png", pending: false },
    { path: "/b.png", pending },
  ],
});

it("puts the pictures of a closed group on its line, without a file still being read", () => {
  expect(placeViewedImages([toggle, images(false)])).toEqual([
    { ...toggle, viewedImages: ["/a.png", "/b.png"] },
  ]);
  expect(placeViewedImages([toggle, images(true)])).toEqual([
    { ...toggle, viewedImages: ["/a.png"] },
  ]);
});

it("leaves the pictures of an open group to its entries", () => {
  expect(placeViewedImages([toggle, work, images(false)])).toEqual([toggle, work]);
});

it("never spends a button on standing for a single picture", () => {
  expect(thumbCounts(5)).toEqual({ shown: 5, more: 0 });
  expect(thumbCounts(6)).toEqual({ shown: 4, more: 2 });
});
