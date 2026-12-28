import { useLayoutEffect, useRef } from "react";

import { getRenderedAppearance, subscribeRenderedAppearance } from "../hooks/useTheme";
import { observeResize } from "../lib/observeResize";
import { cn } from "../lib/utils";

type Rgb = readonly [red: number, green: number, blue: number];

/** The color of a cell with its opacity from 0 to 1, or null to leave the cell empty. */
export type PixelPainter = (grid: {
  readonly columns: number;
  readonly rows: number;
  readonly color: Rgb;
  readonly isDark: boolean;
}) => (column: number, row: number) => readonly [Rgb, number] | null;

let probe: CanvasRenderingContext2D | null = null;
/** Any CSS color as numbers; the browser may report it in a color space canvas code cannot read. */
function toRgb(color: string): Rgb {
  if (probe === null) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    probe = canvas.getContext("2d", { willReadFrequently: true })!;
  }
  probe.clearRect(0, 0, 1, 1);
  probe.fillStyle = color;
  probe.fillRect(0, 0, 1, 1);
  const [red = 0, green = 0, blue = 0] = probe.getImageData(0, 0, 1, 1).data;
  return [red, green, blue];
}

function paint(
  canvas: HTMLCanvasElement,
  cellSize: number,
  hasGaps: boolean,
  painter: PixelPainter,
) {
  const ratio = window.devicePixelRatio || 1;
  const width = Math.round(canvas.clientWidth * ratio);
  const height = Math.round(canvas.clientHeight * ratio);
  if (width === 0 || height === 0) return;
  // Whole device pixels, or the cells come out uneven.
  const cell = Math.max(1, Math.round(cellSize * ratio));
  const columns = Math.ceil(width / cell);
  const rows = Math.ceil(height / cell);
  const colorAt = painter({
    columns,
    rows,
    color: toRgb(getComputedStyle(canvas).color),
    isDark: getRenderedAppearance() === "dark",
  });
  // One pixel for each cell, then scaled up: far quicker than drawing every cell.
  const small = document.createElement("canvas");
  small.width = columns;
  small.height = rows;
  const smallContext = small.getContext("2d")!;
  const image = smallContext.createImageData(columns, rows);
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const painted = colorAt(column, row);
      if (painted === null) continue;
      const [[red, green, blue], opacity] = painted;
      image.data.set([red, green, blue, opacity * 255], (row * columns + column) * 4);
    }
  }
  smallContext.putImageData(image, 0, 0);
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d")!;
  context.imageSmoothingEnabled = false;
  context.drawImage(small, 0, 0, columns * cell, rows * cell);
  const gap = Math.max(1, Math.round(ratio * 0.75));
  if (!hasGaps || cell <= gap) return;
  for (let x = cell - gap; x < width; x += cell) context.clearRect(x, 0, gap, height);
  for (let y = cell - gap; y < height; y += cell) context.clearRect(0, y, width, gap);
}

/** A still drawing made of square cells, in the element's text color. */
export function PixelCanvas(props: {
  readonly className: string;
  /** In CSS pixels, when the class does not set it. */
  readonly height?: number;
  readonly cellSize: number;
  /** Leaves a thin line between the cells. */
  readonly hasGaps?: boolean;
  readonly painter: PixelPainter;
}) {
  const { cellSize, hasGaps = false, painter } = props;
  const ref = useRef<HTMLCanvasElement>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- draws on the canvas element, again when its size or the theme changes
  useLayoutEffect(() => {
    const canvas = ref.current!;
    const draw = () => paint(canvas, cellSize, hasGaps, painter);
    draw();
    const stopObserving = observeResize(canvas, draw);
    let frame = 0;
    // The new theme's colors reach the page after its listeners run.
    const unsubscribe = subscribeRenderedAppearance(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(draw);
    });
    return () => {
      stopObserving();
      unsubscribe();
      cancelAnimationFrame(frame);
    };
  }, [cellSize, hasGaps, painter]);
  return (
    <canvas
      ref={ref}
      aria-hidden
      className={cn("pointer-events-none block", props.className)}
      style={props.height === undefined ? undefined : { height: props.height }}
    />
  );
}
