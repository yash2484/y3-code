import * as Schema from "effect/Schema";

import { useLocalStorage, writeLocalStorageValue } from "../hooks/useLocalStorage";
import type { PixelStyle } from "./pixels.logic";

export type BackgroundPage = "home" | "chat";

const STORAGE_KEYS = {
  home: "t3code:home-background:v1",
  chat: "t3code:chat-background:v1",
} as const;
const Background = Schema.Struct({
  style: Schema.Literals(["glow", "horizon", "dots"]),
  isShown: Schema.Boolean,
});
type Background = typeof Background.Type;
export const DEFAULT_STYLES = { home: "glow", chat: "dots" } as const satisfies Record<
  BackgroundPage,
  PixelStyle
>;
const DEFAULTS: Record<BackgroundPage, Background> = {
  home: { style: DEFAULT_STYLES.home, isShown: true },
  chat: { style: DEFAULT_STYLES.chat, isShown: true },
};

/** A page's background, or null when it has none. Turning it off keeps the style for next time. */
export function useBackground(page: BackgroundPage) {
  const [saved] = useLocalStorage(STORAGE_KEYS[page], DEFAULTS[page], Background);
  const save = (value: Background) =>
    writeLocalStorageValue(STORAGE_KEYS[page], value, DEFAULTS[page], Background, {
      keepRejected: true,
    });
  return {
    style: saved.isShown ? saved.style : null,
    setStyle: (style: PixelStyle | null) =>
      save(style === null ? { ...saved, isShown: false } : { style, isShown: true }),
    toggle: () => save({ ...saved, isShown: !saved.isShown }),
  };
}
