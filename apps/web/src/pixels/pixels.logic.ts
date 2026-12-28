export type PixelStyle = "glow" | "horizon" | "dots";

/** 8x8 ordered dithering: how strong a cell must be to light up, spread evenly from 0 to 1. */
const THRESHOLDS = (() => {
  let matrix = [[0]];
  while (matrix.length < 8) {
    const half = matrix;
    const size = half.length;
    matrix = Array.from({ length: size * 2 }, (_, y) =>
      Array.from({ length: size * 2 }, (_, x) => {
        const quadrant = y < size ? (x < size ? 0 : 2) : x < size ? 3 : 1;
        return 4 * half[y % size]![x % size]! + quadrant;
      }),
    );
  }
  return matrix.map((row) => row.map((value) => (value + 0.5) / 64));
})();
export const threshold = (column: number, row: number) => THRESHOLDS[row & 7]![column & 7]!;

const DOT_SPACING = 6;

interface Area {
  readonly width: number;
  readonly height: number;
  /** Where the light comes from, down from the top. */
  readonly center: number;
}

/**
 * How strongly the background shows at a point, from 0 to 1, in CSS pixels. It is 0 along the
 * edges it does not touch on purpose, so the background never ends in a line.
 */
export function strengthAt(style: PixelStyle, x: number, y: number, area: Area): number {
  const fromCenter = x - area.width / 2;
  if (style === "horizon") {
    const edge = fromCenter / (area.width / 2);
    return Math.max(0, 0.8 - 0.65 * edge * edge - Math.abs(y - area.center) / 78);
  }
  const reach = y < area.center ? area.center : area.height - area.center;
  const down = (y - area.center) / reach;
  if (style === "dots") {
    return Math.max(0, 1 - Math.hypot(fromCenter / (area.width * 0.62), down));
  }
  const across = fromCenter / Math.min(area.width * 0.56, 620);
  return Math.max(0, 1 - Math.hypot(across, down)) ** 1.35;
}

/** Whether a cell is lit. Dots keep to a grid and vary in color; the others vary in density. */
export function isLit(style: PixelStyle, column: number, row: number, strength: number): boolean {
  if (strength <= 0) return false;
  return style === "dots"
    ? column % DOT_SPACING === 0 && row % DOT_SPACING === 0
    : strength >= threshold(column, row) * 0.92;
}
