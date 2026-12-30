import { EYE_COLOR, type FaceMood } from "./faces.logic";
import { type Cells, mix, paint } from "./pixels.logic";

const ROUND = [
  "...aaaaa...",
  ".aaaaaaaaa.",
  ".aaaaaaaaa.",
  "aaaaaaaaaaa",
  "aaaaaaaaaaa",
  "aaaaaaaaaaa",
  "aaaaaaaaaaa",
  "aaaaaaaaaaa",
  ".aaaaaaaaa.",
  ".aaaaaaaaa.",
  "...aaaaa...",
];

/** The color of a ball's top and bottom panels. "same" is a ball of one color. */
export const PANEL_COLORS = ["same", "#c3cad6", "#e5b93c", "#5c5c6b"] as const;

const EXPRESSIONS: Record<FaceMood, ReadonlyArray<string>> = {
  working: [".......", "#.....#", "#.....#"],
  asks: ["www.www", "w#w.w#w", "www.www", ".......", "...#..."],
  done: [".#...#.", "#.#.#.#", ".......", ".#####.", "..###.."],
  failed: ["#.#.#.#", ".#...#.", "#.#.#.#", ".......", "..###.."],
  idle: [".......", "##...##"],
};

export function drawBall(
  cells: Cells,
  look: { readonly color: string; readonly panels: string },
  mood: FaceMood,
) {
  const seam = mix(look.color, "#000000", 0.45);
  const panels = look.panels === "same" ? look.color : look.panels;
  ROUND.forEach((row, y) =>
    [...row].forEach((cell, x) => {
      if (cell !== "a") return;
      const side = Math.abs(x - 5);
      const isCap = y < 3 || y > 7;
      const isSeam =
        (isCap && side === 0) ||
        ((y < 2 || y > 8) && side === 3) ||
        ((y === 2 || y === 8) && side === 4) ||
        (y === 5 && side === 5) ||
        (panels !== look.color && (y === 2 || y === 8));
      const fill = isCap ? panels : look.color;
      const lit = x + y < 6 ? mix(fill, "#ffffff", 0.78) : fill;
      paint(
        cells,
        ["#"],
        { "#": isSeam ? seam : x + y > 15 ? mix(fill, "#000000", 0.82) : lit },
        x,
        y,
      );
    }),
  );
  paint(cells, EXPRESSIONS[mood], { "#": EYE_COLOR, w: "#ffffff" }, 2, 3);
}
