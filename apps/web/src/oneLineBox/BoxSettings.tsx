import type { ReactNode, Ref } from "react";

/**
 * One row of the attach button, the text and the send button. The text keeps its width while it
 * grows, so a word never jumps back to the line above, and the buttons stay at the bottom.
 */
export const ONE_LINE_BOX = {
  surface: "relative grid grid-cols-[auto_minmax(0,1fr)_auto] items-end",
  text: "col-start-2 row-start-1 px-2 py-3 sm:pt-3",
  editor: "min-h-[calc(1lh+--spacing(2))]",
  placeholder: "truncate",
  below: "col-span-full row-start-2",
  footer: "contents",
  attach: "col-start-1 row-start-1 ps-2 pb-2.5",
  // Static, so a voice notice above it takes its width from the whole box.
  actions: "static col-start-3 row-start-1 pe-2 pb-2",
};

/** The start of the row below a one-line box. The box puts its model controls in the host. */
export function BoxSettings({
  hostRef,
  children,
}: {
  hostRef: Ref<HTMLDivElement>;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 items-center gap-1">
      <div
        ref={hostRef}
        className="flex min-w-0 shrink-0 items-center gap-1 group-data-compact/composer-context:shrink"
      />
      {children}
    </div>
  );
}
