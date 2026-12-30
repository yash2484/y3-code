import { BALLER_LOOKS, BALLER_SKINS, drawBaller } from "./ballers.logic";
import {
  EYE_COLOR,
  type FaceColor,
  FACE_COLORS,
  FACE_TINTS,
  faceFor,
  type FaceMood,
  facePaths,
  hash,
  IDLE_TINT,
} from "./faces.logic";
import { drawJersey, JERSEY_NUMBERS, JERSEY_TRIMS } from "./jerseys.logic";
import { drawBall, PANEL_COLORS } from "./balls.logic";
import { BOARDS, drawHoop } from "./hoops.logic";
import { type Cells, idleGray, type Layer, layersOf } from "./pixels.logic";

export const AVATAR_STYLES = ["critters", "ballers", "hoops", "jerseys", "balls"] as const;
export type AvatarStyle = (typeof AVATAR_STYLES)[number];

/** Tan is lost against skin, and orange behind the ball. */
export const TEAM_COLORS = FACE_COLORS.filter((color) => color !== "tan" && color !== "orange");

/** Takes one choice after another out of a thread's hash, each independent of the last. */
function picker(seed: string) {
  let rest = hash(seed);
  return <T>(choices: ReadonlyArray<T>): T => {
    const picked = choices[rest % choices.length]!;
    rest = Math.floor(rest / choices.length);
    return picked;
  };
}

function critter(seed: string, mood: FaceMood): Layer[] {
  const { shape, color } = faceFor(seed);
  const tint = mood === "idle" ? IDLE_TINT : FACE_TINTS[color];
  const paths = facePaths(shape, mood);
  return [
    { fill: tint.light, d: paths.light },
    { fill: tint.base, d: paths.base },
    { fill: tint.dark, d: paths.dark },
    { fill: EYE_COLOR, d: paths.eyes },
  ];
}

function draw(style: Exclude<AvatarStyle, "critters">, seed: string, mood: FaceMood): Cells {
  const pick = picker(seed);
  const colorOf = (colors: ReadonlyArray<FaceColor>) => FACE_TINTS[pick(colors)].base;
  const cells: Cells = [];
  switch (style) {
    case "ballers":
      drawBaller(
        cells,
        { band: colorOf(TEAM_COLORS), look: pick(BALLER_LOOKS), skin: pick(BALLER_SKINS) },
        mood,
      );
      break;
    case "hoops":
      drawHoop(cells, { color: colorOf(TEAM_COLORS), board: pick(BOARDS) }, mood);
      break;
    case "jerseys":
      drawJersey(
        cells,
        { color: colorOf(FACE_COLORS), trim: pick(JERSEY_TRIMS), number: pick(JERSEY_NUMBERS) },
        mood,
      );
      break;
    case "balls":
      drawBall(cells, { color: colorOf(FACE_COLORS), panels: pick(PANEL_COLORS) }, mood);
      break;
  }
  return mood === "idle" ? cells.map((fill) => fill && idleGray(fill)) : cells;
}

/** A thread keeps its avatar in each style. Only the mood changes it. */
export function avatarLayers(style: AvatarStyle, seed: string, mood: FaceMood): Layer[] {
  return style === "critters" ? critter(seed, mood) : layersOf(draw(style, seed, mood));
}
