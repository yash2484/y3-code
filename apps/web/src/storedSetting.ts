import * as Atom from "effect/reactivity/Atom";
import type * as Schema from "effect/Schema";

import {
  readLocalStorageValue,
  subscribeLocalStorageKey,
  writeLocalStorageValue,
} from "./hooks/useLocalStorage";

/** A setting kept on this device, with one storage read and listener for everything that shows it. */
export function storedSetting<T, E>(key: string, fallback: T, schema: Schema.Codec<T, E>) {
  const atom = Atom.make((get): T => {
    const read = () => readLocalStorageValue(key, fallback, schema);
    get.addFinalizer(subscribeLocalStorageKey(key, () => get.setSelf(read())));
    return read();
  }).pipe(Atom.setIdleTTL(0), Atom.withLabel(key));
  const write = (value: T) =>
    writeLocalStorageValue(key, value, fallback, schema, { keepRejected: true });
  return { atom, write };
}
