import { msg, useGT, useMessages } from "gt-react";

import { SettingResetButton, SettingsRow } from "../components/settings/settingsLayout";
import { useSearchableSetting } from "../components/settings/settingsSearch";
import { Switch } from "../components/ui/switch";
import { useRowColors } from "./rowColorSetting";
import { ROW_COLORS, type RowColor } from "./rowColors.logic";

const COLORS: Record<
  RowColor,
  { readonly label: string; readonly description: string; readonly swatch: string }
> = {
  needsYou: {
    label: msg("Tint the row that needs you"),
    description: msg("Amber when an agent waits for you, red when it failed."),
    swatch: "bg-warning",
  },
  plan: {
    label: msg("Plan ready"),
    description: msg("Violet when an agent has written a plan and waits for your go."),
    swatch: "bg-violet-500",
  },
  lines: {
    label: msg("Uncommitted lines"),
    description: msg(
      "Green for added and red for removed, on threads with their own worktree. Reads the git status of each one in view.",
    ),
    swatch: "bg-success",
  },
  branch: {
    label: msg("Wrong branch"),
    description: msg("A thread's branch shows in amber when its folder is now on a different one."),
    swatch: "bg-warning",
  },
  subagents: {
    label: msg("Subagents at work"),
    description: msg("The count of running subagents turns blue."),
    swatch: "bg-info",
  },
};

export function RowColorSettings() {
  const gt = useGT();
  const m = useMessages();
  const searchableSetting = useSearchableSetting();
  const colors = useRowColors();
  const label = gt`Sidebar colors`;
  return (
    <SettingsRow
      {...searchableSetting("sidebar-colors")}
      description={gt`What color tells you about a thread in the sidebar.`}
      resetAction={
        colors.isDefault ? null : (
          <SettingResetButton
            ariaLabel={gt`Reset ${{ setting: label }} to default`}
            onClick={colors.reset}
          />
        )
      }
    >
      <ul className="mt-3 mb-2 grid gap-3">
        {ROW_COLORS.map((color) => {
          const { description, label: name, swatch } = COLORS[color];
          return (
            <li key={color}>
              <label className="flex cursor-pointer items-start gap-3">
                <span aria-hidden className={`mt-1.5 size-2 shrink-0 rounded-full ${swatch}`} />
                <span className="min-w-0 flex-1 text-sm">
                  {m(name)}
                  <span
                    id={`sidebar-color-${color}`}
                    className="block text-xs text-pretty text-muted-foreground"
                  >
                    {m(description)}
                  </span>
                </span>
                <Switch
                  aria-label={m(name)}
                  aria-describedby={`sidebar-color-${color}`}
                  checked={colors.shows(color)}
                  onCheckedChange={(checked) => colors.setShown(color, checked)}
                />
              </label>
            </li>
          );
        })}
      </ul>
    </SettingsRow>
  );
}
