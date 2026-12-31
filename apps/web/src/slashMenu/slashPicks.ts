import { useAtomValue } from "@effect/atom-react";
import * as Schema from "effect/Schema";

import type { ComposerCommandItem } from "../components/chat/ComposerCommandMenu";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { storedSetting } from "../storedSetting";
import { addSlashPick, slashPickKey } from "./slashMenu.logic";

const slashPicks = storedSetting<ReadonlyArray<string>, ReadonlyArray<string>>(
  "t3code:slash-menu-picks:v1",
  [],
  Schema.Array(Schema.String),
);

export const useSlashPicks = () => useAtomValue(slashPicks.atom);

/** Counts a skill or command that was chosen from a menu, so it moves up in the `/` menu. */
export function rememberSlashPick(item: ComposerCommandItem) {
  if (
    item.type !== "skill" &&
    item.type !== "slash-command" &&
    item.type !== "provider-slash-command"
  )
    return;
  slashPicks.write(addSlashPick(appAtomRegistry.get(slashPicks.atom), slashPickKey(item)));
}
