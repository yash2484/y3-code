import { useAtomValue } from "@effect/atom-react";
import * as Schema from "effect/Schema";

import { storedSetting } from "../storedSetting";

const oneLineBox = storedSetting("t3code:one-line-box:v1", true, Schema.Boolean);

export function useOneLineBox() {
  return { isOn: useAtomValue(oneLineBox.atom), setOn: oneLineBox.write };
}
