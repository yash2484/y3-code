import { EYE_COLOR, type FaceMood } from "./faces.logic";
import { type Cells, paint } from "./pixels.logic";

const HAIR = { black: "#3a2d28", brown: "#6b3f1e", blond: "#d9a441" } as const;

interface Look {
  /** The two rows above the headband. */
  readonly top: readonly [string, string];
  readonly hair: string;
  /** How far down the hair hangs beside the face, in rows. */
  readonly sides?: number;
  readonly beard?: boolean;
}

// prettier-ignore
export const BALLER_LOOKS: ReadonlyArray<Look> = [
  { top: [".hhhhhhhhh.", "hhhhhhhhhhh"], hair: HAIR.black, beard: true },
  { top: ["hhhhhhhhhhh", "hhhhhhhhhhh"], hair: HAIR.black, sides: 3 },
  { top: ["..hhhhhhh..", ".hhhhhhhhh."], hair: HAIR.brown },
  { top: ["..sssssss..", ".sssssssss."], hair: HAIR.brown, beard: true },
  { top: ["....hhh....", ".hhhhhhhhh."], hair: HAIR.black },
  { top: ["....hhh....", ".ssshhhsss."], hair: HAIR.blond },
  { top: [".hhhhhhhhh.", "hhhhhhhhhhh"], hair: HAIR.brown, sides: 6 },
  { top: [".h.h.h.h.h.", ".hhhhhhhhh."], hair: HAIR.black },
];

// prettier-ignore
export const BALLER_SKINS = ["#f0c8a0", "#e0ac7e", "#c98d5f", "#a56a43", "#8d5a3b", "#7a4b31"] as const;

/** Under the headband, from the second column. "q" is a drop of sweat. */
const EXPRESSIONS: Record<FaceMood, ReadonlyArray<string>> = {
  working: [".........", ".ww...ww.", ".w#...w#.", ".........", "...###..."],
  asks: [".ww...ww.", ".ww...ww.", ".w#...w#.", ".........", "...mmm...", "...mmm..."],
  done: ["..#...#..", ".#.#.#.#.", ".........", ".........", "..wwwww..", "...mmm..."],
  failed: [".#.....#.", "..#...#..", ".w#...#w.", ".........", "...###...", "..#...#.."],
  idle: [".........", ".........", ".##...##.", ".........", "....##..."],
};

export function drawBaller(
  cells: Cells,
  { band, look, skin }: { readonly look: Look; readonly skin: string; readonly band: string },
  mood: FaceMood,
) {
  const palette = {
    h: look.hair,
    s: skin,
    b: band,
    w: "#ffffff",
    m: "#7c1f24",
    q: "#5bb8ff",
    "#": EYE_COLOR,
  };
  const face = Array.from({ length: 6 }, () => "sssssssssss");
  paint(cells, [...look.top, "bbbbbbbbbbb", ...face, ".sssssssss.", "..sssssss.."], palette);
  const sides = Array.from({ length: look.sides ?? 0 }, () => "h.........h");
  paint(cells, sides, palette, 0, 3);
  if (look.beard) {
    paint(cells, ["h.........h", "hh.......hh", ".hhhhhhhhh.", "..hhhhhhh.."], palette, 0, 7);
  }
  paint(cells, EXPRESSIONS[mood], palette, 1, 3);
  if (mood === "failed") paint(cells, ["q", "q"], palette, 10, 3);
}
