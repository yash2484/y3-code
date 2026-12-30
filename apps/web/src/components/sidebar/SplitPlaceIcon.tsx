import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useGT } from "gt-react";

import { useSplitPlace } from "../../threadSplitStore";

/** A small map of the split with this thread's pane filled in, while the split is on screen. */
export function SplitPlaceIcon({ threadRef }: { threadRef: ScopedThreadRef }) {
  const gt = useGT();
  const place = useSplitPlace(threadRef);
  if (place === null) return null;
  const [column = 0, row = 0, columnSpan = 1, rowSpan = 1] = [...place].map(Number);
  const size = (span: number) => (span === 2 ? 10 : 4.5);
  return (
    <svg
      role="img"
      aria-label={gt`Shown in split view`}
      data-split-place={place}
      viewBox="0 0 14 14"
      className="size-3.5 shrink-0 text-primary"
    >
      <rect
        x="0.5"
        y="0.5"
        width="13"
        height="13"
        rx="3"
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.55"
      />
      <rect
        x={2 + column * 5.5}
        y={2 + row * 5.5}
        width={size(columnSpan)}
        height={size(rowSpan)}
        rx="1.25"
        fill="currentColor"
      />
    </svg>
  );
}
