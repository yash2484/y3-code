import type { FaceMood } from "./faces.logic";
import { type Cells, mix, paint } from "./pixels.logic";

const SHIRT = [
  ".cc.....cc.",
  ".cct...tcc.",
  ".ccctttccc.",
  ".ccccccccc.",
  "ccccccccccc",
  "ccccccccccc",
  "ccccccccccc",
  "ccccccccccc",
  "ccccccccccc",
  "ccccccccccc",
  "ccccccccccc",
];

/** 3 by 5 each, row after row. */
// prettier-ignore
const DIGITS = [
  "####.##.##.####", ".#.##..#..#.###", "###..#####..###", "###..####..####", "#.##.####..#..#",
  "####..###..####", "####..####.####", "###..#..#..#..#", "####.#####.####", "####.####..####",
];

/** Shown where the number was, once a thread wants the user's eye. */
const SYMBOLS: Partial<Record<FaceMood, ReadonlyArray<string>>> = {
  asks: ["..q..", "..q..", "..q..", ".....", "..q.."],
  done: [".....", "....n", "n..n.", ".nn..", "....."],
  failed: ["n...n", ".n.n.", "..n..", ".n.n.", "n...n"],
};

export const JERSEY_TRIMS = ["#ffffff", "#ffe28a"] as const;
export const JERSEY_NUMBERS = Array.from({ length: 100 }, (_, number) => number);

export function drawJersey(
  cells: Cells,
  look: { readonly color: string; readonly trim: string; readonly number: number },
  mood: FaceMood,
) {
  const palette = { c: mix(look.color, "#000000", 0.72), t: look.trim, n: "#ffffff", q: "#ffd34d" };
  paint(cells, SHIRT, palette);
  // An idle shirt hangs without its hem, so it differs from a working one by more than its gray.
  if (mood !== "idle") paint(cells, ["ttttttttttt"], palette, 0, 10);
  const symbol = SYMBOLS[mood];
  if (symbol) {
    paint(cells, symbol, palette, 3, 4);
    return;
  }
  const digits = [...String(look.number)];
  digits.forEach((digit, index) => {
    const shape = DIGITS[Number(digit)]!;
    const rows = [0, 3, 6, 9, 12].map((start) => shape.slice(start, start + 3));
    paint(cells, rows, { "#": palette.n }, digits.length > 1 ? 2 + index * 4 : 4, 4);
  });
}
