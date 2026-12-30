import { cn } from "../lib/utils";
import { avatarLayers, type AvatarStyle } from "./avatars.logic";
import type { FaceMood } from "./faces.logic";
import { useAvatarStyle } from "./faceSetting";

interface FaceProps {
  readonly seed: string;
  readonly mood: FaceMood;
  readonly className?: string | undefined;
}

export function ThreadFace(props: FaceProps) {
  const { style } = useAvatarStyle();
  return <Avatar {...props} avatarStyle={style} />;
}

export function Avatar(props: FaceProps & { readonly avatarStyle: AvatarStyle }) {
  return (
    <svg
      viewBox="0 0 11 11"
      shapeRendering="crispEdges"
      aria-hidden="true"
      data-mood={props.mood}
      data-avatar-style={props.avatarStyle}
      // Pixels rather than rem: a multiple of 11 keeps every cell the same size.
      className={cn("size-[33px] shrink-0", props.className)}
    >
      {avatarLayers(props.avatarStyle, props.seed, props.mood).map((layer) => (
        <path key={layer.fill} fill={layer.fill} d={layer.d} />
      ))}
    </svg>
  );
}
