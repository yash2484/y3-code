import { useGT } from "gt-react";

import { SettingResetButton, SettingsRow } from "../components/settings/settingsLayout";
import { useSearchableSetting } from "../components/settings/settingsSearch";
import { Switch } from "../components/ui/switch";
import { useOneLineBox } from "./useOneLineBox";

export function OneLineBoxSetting() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const { isOn, setOn } = useOneLineBox();
  const label = gt`One-line message box`;
  return (
    <SettingsRow
      {...searchableSetting("one-line-box")}
      description={gt`Starts as one line and grows as you type, with the model, permissions and branch in a row below. Home and new threads keep the tall box.`}
      resetAction={
        isOn ? null : (
          <SettingResetButton
            ariaLabel={gt`Reset ${{ setting: label }} to default`}
            onClick={() => setOn(true)}
          />
        )
      }
      control={<Switch checked={isOn} onCheckedChange={setOn} aria-label={label} />}
    />
  );
}
