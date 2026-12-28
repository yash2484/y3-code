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
import { type BackgroundPage, DEFAULT_STYLES, useBackground } from "./backgroundSetting";
import type { PixelStyle } from "./pixels.logic";

const NONE = "none";
const STYLE_LABELS: Record<PixelStyle | typeof NONE, string> = {
  glow: msg("Glow"),
  horizon: msg("Horizon"),
  dots: msg("Dots"),
  none: msg("None"),
};
const STYLES = ["glow", "horizon", "dots", NONE] as const;

function BackgroundRow(props: {
  readonly page: BackgroundPage;
  readonly id: "home-background" | "chat-background";
  readonly description: string;
  readonly label: string;
}) {
  const gt = useGT();
  const m = useMessages();
  const searchableSetting = useSearchableSetting();
  const { style, setStyle } = useBackground(props.page);
  const initial = DEFAULT_STYLES[props.page];
  return (
    <SettingsRow
      {...searchableSetting(props.id)}
      description={props.description}
      resetAction={
        style !== initial ? (
          <SettingResetButton
            ariaLabel={gt`Reset ${{ setting: props.label }} to default`}
            onClick={() => setStyle(initial)}
          />
        ) : null
      }
      control={
        <div className="w-full sm:w-40">
          <Select
            value={style ?? NONE}
            onValueChange={(value) => {
              const picked = STYLES.find((candidate) => candidate === value);
              if (picked !== undefined) setStyle(picked === NONE ? null : picked);
            }}
          >
            <SelectTrigger size="sm" className="w-full min-w-0" aria-label={props.label}>
              <SelectValue>{m(STYLE_LABELS[style ?? NONE])}</SelectValue>
            </SelectTrigger>
            <SelectPopup align="end" alignItemWithTrigger={false}>
              {STYLES.map((value) => (
                <SelectItem key={value} value={value}>
                  {m(STYLE_LABELS[value])}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </div>
      }
    />
  );
}

export function BackgroundSettings() {
  const gt = useGT();
  return (
    <>
      <BackgroundRow
        page="home"
        id="home-background"
        label={gt`Home background`}
        description={gt`The pixel pattern on Home. It turns amber when an agent needs you.`}
      />
      <BackgroundRow
        page="chat"
        id="chat-background"
        label={gt`Chat background`}
        description={gt`The pixel pattern behind a chat's message box.`}
      />
    </>
  );
}
