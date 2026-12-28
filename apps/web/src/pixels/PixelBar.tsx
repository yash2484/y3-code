import { cn } from "../lib/utils";
import { PixelCanvas, type PixelPainter } from "./PixelCanvas";
import { threshold } from "./pixels.logic";

const GRAY = [140, 140, 150] as const;

const barPainter =
  (percent: number): PixelPainter =>
  ({ columns, color }) => {
    const filled = percent <= 0 ? 0 : Math.max(2, Math.round((columns * percent) / 100));
    return (column, row) => {
      const isFilled = column < filled;
      if (threshold(column, row) >= (isFilled ? 0.8 : 0.2)) return null;
      return isFilled ? [color, 1] : [GRAY, 0.6];
    };
  };

/** How much of a usage limit is shown, with a line where an even pace would be. */
export function PixelBar(props: {
  readonly percent: number;
  readonly tone: "error" | "warning" | null;
  readonly pace: number | null;
  readonly className?: string;
}) {
  const { percent, tone, pace } = props;
  return (
    <span className={cn("relative block h-2 forced-colors:outline", props.className)}>
      <PixelCanvas
        className={cn(
          "size-full rounded-xs rtl:-scale-x-100",
          tone === "error" ? "text-error" : tone === "warning" ? "text-warning" : "text-info",
        )}
        cellSize={1.5}
        painter={barPainter(percent)}
      />
      {pace !== null ? (
        <span
          className="absolute -inset-y-0.5 w-px bg-foreground/70"
          style={{ insetInlineStart: `clamp(0px, ${pace}%, calc(100% - 1px))` }}
        />
      ) : null}
    </span>
  );
}
