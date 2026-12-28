import { cn } from "../lib/utils";
import { PixelCanvas, type PixelPainter } from "./PixelCanvas";
import { isLit, type PixelStyle, strengthAt } from "./pixels.logic";

const CELL_SIZE = 3;
// Down from the top of the area: Home's message box.
const HOME_CENTER = 190;

const mix = (
  from: readonly [number, number, number],
  to: readonly [number, number, number],
  amount: number,
) =>
  [
    from[0] + (to[0] - from[0]) * amount,
    from[1] + (to[1] - from[1]) * amount,
    from[2] + (to[2] - from[2]) * amount,
  ] as const;
const BLACK = [0, 0, 0] as const;
const WHITE = [255, 255, 255] as const;

const backdropPainter =
  (style: PixelStyle, place: "home" | "chat", level: number): PixelPainter =>
  ({ columns, rows, color, isDark }) => {
    const area = {
      width: columns * CELL_SIZE,
      height: rows * CELL_SIZE,
      center: place === "chat" ? rows * CELL_SIZE : style === "horizon" ? 0 : HOME_CENTER,
    };
    // Weak cells sink into the page, so they are darker on a dark one and paler on a light one.
    const weak = isDark ? mix(color, BLACK, 0.5) : mix(color, WHITE, 0.65);
    const strong = isDark ? mix(color, WHITE, 0.25) : color;
    return (column, row) => {
      const x = column * CELL_SIZE;
      const y = row * CELL_SIZE;
      const strength = strengthAt(style, x, y, area) * level;
      if (!isLit(style, column, row, strength)) return null;
      if (style === "dots") return [color, strength];
      const heat = Math.min(1, strength * 1.5);
      return [
        heat < 0.5 ? mix(weak, color, heat * 2) : mix(color, strong, heat * 2 - 1),
        isDark ? 0.85 : 0.7,
      ];
    };
  };

/** A quiet pixel pattern behind Home or a chat. It never moves. */
export function PixelBackdrop(props: {
  readonly style: PixelStyle;
  readonly place: "home" | "chat";
  readonly tone: "waiting" | "working" | "quiet";
  readonly className: string;
  readonly height?: number;
}) {
  const level = props.place === "chat" ? 0.55 : props.tone === "quiet" ? 0.4 : 1;
  return (
    <PixelCanvas
      className={cn(
        "w-full",
        props.tone === "waiting" ? "text-warning" : "text-info",
        props.className,
      )}
      {...(props.height === undefined ? {} : { height: props.height })}
      cellSize={CELL_SIZE}
      hasGaps
      painter={backdropPainter(props.style, props.place, level)}
    />
  );
}
