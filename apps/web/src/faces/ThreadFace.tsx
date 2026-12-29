import { cn } from "../lib/utils";
import { EYE_COLOR, faceFor, type FaceMood, facePaths, FACE_TINTS, IDLE_TINT } from "./faces.logic";

export function ThreadFace(props: {
  readonly seed: string;
  readonly mood: FaceMood;
  readonly className?: string | undefined;
}) {
  const { shape, color } = faceFor(props.seed);
  const tint = props.mood === "idle" ? IDLE_TINT : FACE_TINTS[color];
  const paths = facePaths(shape, props.mood);
  return (
    <svg
      viewBox="0 0 11 11"
      shapeRendering="crispEdges"
      aria-hidden="true"
      data-mood={props.mood}
      // Pixels rather than rem: a multiple of 11 keeps every cell the same size.
      className={cn("size-[33px] shrink-0", props.className)}
    >
      <path fill={tint.light} d={paths.light} />
      <path fill={tint.base} d={paths.base} />
      <path fill={tint.dark} d={paths.dark} />
      <path fill={EYE_COLOR} d={paths.eyes} />
    </svg>
  );
}
