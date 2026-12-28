import { useGT } from "gt-react";
import { Grid3x3Icon } from "lucide-react";

import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { Toggle } from "../components/ui/toggle";
import { type BackgroundPage, useBackground } from "./backgroundSetting";

/** Turns the pixel background of the page it is on off and back on. */
export function BackgroundToggle({ page }: { readonly page: BackgroundPage }) {
  const gt = useGT();
  const { style, toggle } = useBackground(page);
  return (
    <SharedTooltipTrigger
      render={<span className="flex shrink-0 max-sm:me-4" />}
      label={style === null ? gt`Show the pixel background` : gt`Hide the pixel background`}
      side="bottom"
    >
      <Toggle
        className="shrink-0 [-webkit-app-region:no-drag]"
        pressed={style !== null}
        onPressedChange={toggle}
        aria-label={gt`Pixel background`}
        variant="ghost"
        size="sm"
      >
        <Grid3x3Icon className="size-4" />
      </Toggle>
    </SharedTooltipTrigger>
  );
}
