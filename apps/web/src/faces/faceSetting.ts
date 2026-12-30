import { useAtomValue } from "@effect/atom-react";
import * as Schema from "effect/Schema";

import { storedSetting } from "../storedSetting";
import { AVATAR_STYLES, type AvatarStyle } from "./avatars.logic";
import type { FaceMode } from "./faces.logic";

export const DEFAULT_FACE_MODE: FaceMode = "all";
const faceMode = storedSetting<FaceMode, string>(
  "t3code:thread-faces:v1",
  DEFAULT_FACE_MODE,
  Schema.Literals(["all", "active", "none"]),
);

export function useFaceMode() {
  return { mode: useAtomValue(faceMode.atom), setMode: faceMode.write };
}

export const DEFAULT_AVATAR_STYLE: AvatarStyle = "critters";
const avatarStyle = storedSetting<AvatarStyle, string>(
  "t3code:avatar-style:v1",
  DEFAULT_AVATAR_STYLE,
  Schema.Literals(AVATAR_STYLES),
);

export function useAvatarStyle() {
  return { style: useAtomValue(avatarStyle.atom), setStyle: avatarStyle.write };
}
