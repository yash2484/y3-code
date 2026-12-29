import { msg, useGT, useMessages } from "gt-react";

import { SettingResetButton, SettingsRow } from "../components/settings/settingsLayout";
import { useSearchableSetting } from "../components/settings/settingsSearch";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select";
import { DEFAULT_FACE_MODE, useFaceMode } from "./faceSetting";
import type { FaceMode } from "./faces.logic";

const MODE_LABELS: Record<FaceMode, string> = {
  all: msg("Every thread"),
  active: msg("Working or waiting"),
  none: msg("None"),
};
const MODES = ["all", "active", "none"] as const;

export function FaceSettings() {
  const gt = useGT();
  const m = useMessages();
  const searchableSetting = useSearchableSetting();
  const { mode, setMode } = useFaceMode();
  const label = gt`Thread faces`;
  return (
    <SettingsRow
      {...searchableSetting("thread-faces")}
      description={gt`Small pixel faces beside threads, on Home and in the sidebar. Their eyes show what the agent is doing.`}
      resetAction={
        mode !== DEFAULT_FACE_MODE ? (
          <SettingResetButton
            ariaLabel={gt`Reset ${{ setting: label }} to default`}
            onClick={() => setMode(DEFAULT_FACE_MODE)}
          />
        ) : null
      }
      control={
        <div className="w-full sm:w-44">
          <Select
            value={mode}
            onValueChange={(value) => {
              const picked = MODES.find((candidate) => candidate === value);
              if (picked !== undefined) setMode(picked);
            }}
          >
            <SelectTrigger size="sm" className="w-full min-w-0" aria-label={label}>
              <SelectValue>{m(MODE_LABELS[mode])}</SelectValue>
            </SelectTrigger>
            <SelectPopup align="end" alignItemWithTrigger={false}>
              {MODES.map((value) => (
                <SelectItem key={value} value={value}>
                  {m(MODE_LABELS[value])}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </div>
      }
    />
  );
}
