import { useAtomValue } from "@effect/atom-react";
import * as Atom from "effect/reactivity/Atom";
import * as Schema from "effect/Schema";

import {
  readLocalStorageValue,
  subscribeLocalStorageKey,
  writeLocalStorageValue,
} from "../hooks/useLocalStorage";
import type { FaceMode } from "./faces.logic";

const STORAGE_KEY = "t3code:thread-faces:v1";
const Mode = Schema.Literals(["all", "active", "none"]);
export const DEFAULT_FACE_MODE: FaceMode = "all";

/** One storage read and listener for every thread row in the sidebar. */
const faceModeAtom = Atom.make((get): FaceMode => {
  const read = () => readLocalStorageValue<FaceMode, string>(STORAGE_KEY, DEFAULT_FACE_MODE, Mode);
  get.addFinalizer(subscribeLocalStorageKey(STORAGE_KEY, () => get.setSelf(read())));
  return read();
}).pipe(Atom.setIdleTTL(0), Atom.withLabel("web-face-mode"));

export function useFaceMode() {
  const mode = useAtomValue(faceModeAtom);
  const setMode = (value: FaceMode) =>
    writeLocalStorageValue(STORAGE_KEY, value, DEFAULT_FACE_MODE, Mode, { keepRejected: true });
  return { mode, setMode };
}
