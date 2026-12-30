import type { FaceMood } from "./faces.logic";
import { type Cells, mix, paint } from "./pixels.logic";

/** What is painted on the backboard: "c" the thread's color, "l" the light board. */
// prettier-ignore
export const BOARDS: ReadonlyArray<ReadonlyArray<string>> = [
  ["ccccccccccc", "clllllllllc", "clllccclllc", "clllclclllc", "clllclclllc", "ccccccccccc"],
  ["ccccccccccc", "cllllcccccc", "cllllcccccc", "cllllcccccc", "cllllcccccc", "ccccccccccc"],
  ["ccccccccccc", "cccclllcccc", "cclllllllcc", "cclllllllcc", "cccclllcccc", "ccccccccccc"],
  ["ccccccccccc", "clllllllllc", "ccccccccccc", "clllllllllc", "clllllllllc", "ccccccccccc"],
  ["ccccccccccc", "clllccclllc", "clllccclllc", "clllccclllc", "clllccclllc", "ccccccccccc"],
  ["ccccccccccc", "clllllllccc", "clllllccccc", "clllccccccc", "clccccccccc", "ccccccccccc"],
  ["ccccccccccc", "cllllcllllc", "clccccccclc", "clccccccclc", "cllllcllllc", "ccccccccccc"],
  ["ccccccccccc", "clclclclclc", "cclclclclcc", "clclclclclc", "cclclclclcc", "ccccccccccc"],
];

/** Replaces the thread's board, because a ball off the rim looks much like one on its way. */
// prettier-ignore
const FAILED_BOARD = ["ccccccccccc", "clllxlxlllc", "cllllxllllc", "clllxlxlllc", "clllllllllc", "ccccccccccc"];

const BALL = [".bbb.", "bbdbb", "ddddd", "bbdbb", ".bbb."];
const NET = ["n.n.n.n", ".n.n.n.", ".n.n.n.", "..n.n.."];
/** Pushed apart by the ball going through. */
const FULL_NET = ["n.....n", "n.....n", ".n...n.", ".n...n."];

/** Where the ball is: on its way, above the rim, through the net, or off the rim. */
const BALL_AT: Partial<Record<FaceMood, readonly [number, number]>> = {
  working: [0, 6],
  asks: [3, 1],
  done: [3, 6],
  failed: [6, 6],
};

export function drawHoop(
  cells: Cells,
  { board, color }: { readonly board: ReadonlyArray<string>; readonly color: string },
  mood: FaceMood,
) {
  const palette = {
    c: color,
    l: mix(color, "#ffffff", 0.3),
    r: "#ff5a36",
    n: "#aab0bb",
    b: "#f08a3c",
    d: "#8a4215",
    x: "#d11a2a",
  };
  const ball = BALL_AT[mood];
  const rim = () => paint(cells, ["rrrrrrrrr"], palette, 1, 6);
  paint(cells, mood === "failed" ? FAILED_BOARD : board, palette);
  paint(cells, mood === "done" ? FULL_NET : NET, palette, 2, 7);
  if (mood !== "done") rim();
  if (ball) paint(cells, BALL, palette, ...ball);
  // The ball has dropped through, so the rim is in front of it.
  if (mood === "done") rim();
}
