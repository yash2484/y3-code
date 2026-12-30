import { msg, useGT, useMessages } from "gt-react";
import type { ComponentType } from "react";

import { SettingResetButton, SettingsRow } from "../components/settings/settingsLayout";
import { useSearchableSetting } from "../components/settings/settingsSearch";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select";
import { AVATAR_STYLES, type AvatarStyle } from "./avatars.logic";
import {
  DEFAULT_AVATAR_STYLE,
  DEFAULT_FACE_MODE,
  useAvatarStyle,
  useFaceMode,
} from "./faceSetting";
import type { FaceMode } from "./faces.logic";
import { Avatar } from "./ThreadFace";

const MODE_LABELS: Record<FaceMode, string> = {
  all: msg("Every thread"),
  active: msg("Working or waiting"),
  none: msg("None"),
};
const MODES = ["all", "active", "none"] as const;

const STYLE_LABELS: Record<AvatarStyle, string> = {
  critters: msg("Critters"),
  ballers: msg("Ballers"),
  hoops: msg("Hoop"),
  jerseys: msg("Jerseys"),
  balls: msg("Game balls"),
};
/** Threads whose avatars differ in every way a style can vary. */
const SAMPLES = [
  { seed: "sample-1", mood: "working" },
  { seed: "sample-2", mood: "asks" },
  { seed: "sample-3", mood: "done" },
] as const;

function StyleSample(props: { readonly value: AvatarStyle }) {
  return (
    // In a narrow box whole samples drop out, and the name stays.
    <span className="flex h-[22px] min-w-0 shrink-[9999] flex-wrap gap-1 overflow-hidden">
      {SAMPLES.map((sample) => (
        <Avatar key={sample.seed} {...sample} avatarStyle={props.value} className="size-[22px]" />
      ))}
    </span>
  );
}

function ChoiceRow<T extends string>(props: {
  readonly id: "thread-faces" | "avatar-style";
  readonly label: string;
  readonly description: string;
  readonly values: ReadonlyArray<T>;
  readonly labels: Record<T, string>;
  readonly value: T;
  readonly initial: T;
  readonly onChange: (value: T) => void;
  readonly Sample?: ComponentType<{ readonly value: T }>;
}) {
  const gt = useGT();
  const m = useMessages();
  const searchableSetting = useSearchableSetting();
  const { Sample } = props;
  const choice = (value: T) => (
    <span className="flex min-w-0 items-center gap-2">
      {Sample ? <Sample value={value} /> : null}
      {m(props.labels[value])}
    </span>
  );
  return (
    <SettingsRow
      {...searchableSetting(props.id)}
      description={props.description}
      resetAction={
        props.value !== props.initial ? (
          <SettingResetButton
            ariaLabel={gt`Reset ${{ setting: props.label }} to default`}
            onClick={() => props.onChange(props.initial)}
          />
        ) : null
      }
      control={
        <div className="w-full sm:w-44">
          <Select
            value={props.value}
            onValueChange={(value) => {
              const picked = props.values.find((candidate) => candidate === value);
              if (picked !== undefined) props.onChange(picked);
            }}
          >
            <SelectTrigger size="sm" className="w-full min-w-0" aria-label={props.label}>
              <SelectValue>{choice(props.value)}</SelectValue>
            </SelectTrigger>
            <SelectPopup align="end" alignItemWithTrigger={false}>
              {props.values.map((value) => (
                <SelectItem key={value} value={value}>
                  {choice(value)}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </div>
      }
    />
  );
}

export function FaceSettings() {
  const gt = useGT();
  const { mode, setMode } = useFaceMode();
  const { style, setStyle } = useAvatarStyle();
  return (
    <>
      <ChoiceRow
        id="thread-faces"
        label={gt`Thread avatars`}
        description={gt`Small pixel avatars beside threads, on Home and in the sidebar. They show what the agent is doing.`}
        values={MODES}
        labels={MODE_LABELS}
        value={mode}
        initial={DEFAULT_FACE_MODE}
        onChange={setMode}
      />
      <ChoiceRow
        id="avatar-style"
        label={gt`Avatar style`}
        description={gt`What the avatars look like. Each thread keeps its own in every style.`}
        values={AVATAR_STYLES}
        labels={STYLE_LABELS}
        value={style}
        initial={DEFAULT_AVATAR_STYLE}
        onChange={setStyle}
        Sample={StyleSample}
      />
    </>
  );
}
