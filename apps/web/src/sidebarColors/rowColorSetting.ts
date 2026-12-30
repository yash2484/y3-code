import { useAtomValue } from "@effect/atom-react";
import * as Schema from "effect/Schema";

import { storedSetting } from "../storedSetting";
import { ROW_COLORS, type RowColor } from "./rowColors.logic";

// What is off, so that a color added later starts out on.
const hiddenColors = storedSetting<ReadonlyArray<RowColor>, ReadonlyArray<string>>(
  "t3code:sidebar-colors-off:v1",
  [],
  Schema.Array(Schema.Literals(ROW_COLORS)),
);

export function useRowColors() {
  const off = useAtomValue(hiddenColors.atom);
  return {
    shows: (color: RowColor) => !off.includes(color),
    setShown: (color: RowColor, isShown: boolean) =>
      hiddenColors.write(
        ROW_COLORS.filter((other) => (other === color ? !isShown : off.includes(other))),
      ),
    isDefault: off.length === 0,
    reset: () => hiddenColors.write([]),
  };
}
