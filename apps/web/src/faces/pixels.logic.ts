export const GRID_SIZE = 11;

/** The cells of one avatar, row by row. An empty cell is undefined. */
export type Cells = Array<string | undefined>;

export interface Layer {
  readonly fill: string;
  readonly d: string;
}

function channels(color: string): [number, number, number] {
  const at = (start: number) => Number.parseInt(color.slice(start, start + 2), 16);
  return [at(1), at(3), at(5)];
}

const hex = (values: ReadonlyArray<number>) =>
  `#${values.map((value) => Math.round(value).toString(16).padStart(2, "0")).join("")}`;

/** `share` of `color`, and the rest of `other`. */
export function mix(color: string, other: string, share: number): string {
  const rest = channels(other);
  return hex(channels(color).map((value, index) => value * share + rest[index]! * (1 - share)));
}

/** The gray an idle avatar shows in place of `color`: dimmer, but never lost on a dark sidebar. */
export function idleGray(color: string): string {
  const [red, green, blue] = channels(color);
  const value = (red * 0.3 + green * 0.59 + blue * 0.11) * 0.75 + 28;
  return hex([value, value, value]);
}

/** Paints each character `palette` knows. The others leave the cell as it was. */
export function paint(
  cells: Cells,
  rows: ReadonlyArray<string>,
  palette: Readonly<Record<string, string>>,
  left = 0,
  top = 0,
) {
  rows.forEach((row, y) =>
    [...row].forEach((key, x) => {
      const fill = palette[key];
      if (fill !== undefined) cells[(y + top) * GRID_SIZE + x + left] = fill;
    }),
  );
}

/** One path per color, so an avatar stays a handful of elements. */
export function layersOf(cells: Cells): Layer[] {
  const paths = new Map<string, string>();
  for (let y = 0; y < GRID_SIZE; y++) {
    let start = 0;
    for (let x = 1; x <= GRID_SIZE; x++) {
      const fill = cells[y * GRID_SIZE + start];
      if (x < GRID_SIZE && cells[y * GRID_SIZE + x] === fill) continue;
      if (fill !== undefined) {
        paths.set(fill, `${paths.get(fill) ?? ""}M${start} ${y}h${x - start}v1h-${x - start}z`);
      }
      start = x;
    }
  }
  return [...paths].map(([fill, d]) => ({ fill, d }));
}
