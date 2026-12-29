import * as Schema from "effect/Schema";

import { useLocalStorage, writeLocalStorageValue } from "../hooks/useLocalStorage";
import type { FaceMode } from "./faces.logic";

const STORAGE_KEY = "t3code:thread-faces:v1";
const Mode = Schema.Literals(["all", "active", "none"]);
export const DEFAULT_FACE_MODE: FaceMode = "all";

export function useFaceMode() {
  const [mode] = useLocalStorage<FaceMode, string>(STORAGE_KEY, DEFAULT_FACE_MODE, Mode);
  const setMode = (value: FaceMode) =>
    writeLocalStorageValue(STORAGE_KEY, value, DEFAULT_FACE_MODE, Mode, { keepRejected: true });
  return { mode, setMode };
}
