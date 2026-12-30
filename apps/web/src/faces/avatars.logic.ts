import { BALLER_LOOKS, BALLER_SKINS, drawBaller } from "./ballers.logic";
import {
  EYE_COLOR,
  FACE_COLORS,
  FACE_TINTS,
  faceFor,
  type FaceMood,
  facePaths,
  hash,
  IDLE_TINT,
} from "./faces.logic";
import { BOARDS, drawHoop } from "./hoops.logic";
import { type Cells, idleGray, type Layer, layersOf } from "./pixels.logic";

export const AVATAR_STYLES = ["critters", "ballers", "hoops"] as const;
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
  const color = FACE_TINTS[pick(TEAM_COLORS)].base;
  const cells: Cells = [];
  if (style === "ballers") {
    const look = { band: color, look: pick(BALLER_LOOKS), skin: pick(BALLER_SKINS) };
    drawBaller(cells, look, mood);
  } else {
    drawHoop(cells, { color, board: pick(BOARDS) }, mood);
  }
  return mood === "idle" ? cells.map((fill) => fill && idleGray(fill)) : cells;
}

/** A thread keeps its avatar in each style. Only the mood changes it. */
export function avatarLayers(style: AvatarStyle, seed: string, mood: FaceMood): Layer[] {
  return style === "critters" ? critter(seed, mood) : layersOf(draw(style, seed, mood));
}
