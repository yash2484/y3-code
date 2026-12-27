import * as Schema from "effect/Schema";
import { create } from "zustand";

import { isElectron } from "../env";
import {
  readLocalStorageValue,
  subscribeLocalStorageKey,
  useLocalStorage,
} from "../hooks/useLocalStorage";
import { isWindowsPlatform } from "../lib/utils";

// Kept by the page: the desktop app drops client settings it does not know, and an installed app
// can be older than the frontend it shows.
export const NEEDS_YOU_CARD_STORAGE_KEY = "t3code:needs-you-card:v1";

/** The folder holding NeedsYou.exe, fixed when the frontend is built. */
export const needsYouHelperFolder = import.meta.env.VITE_NEEDS_YOU_HELPER_DIR?.trim() ?? "";

export const needsYouCardAvailable =
  isElectron && needsYouHelperFolder !== "" && isWindowsPlatform(navigator.platform);

export const readNeedsYouCardEnabled = () =>
  readLocalStorageValue(NEEDS_YOU_CARD_STORAGE_KEY, false, Schema.Boolean);

export const subscribeNeedsYouCardEnabled = (listener: () => void) =>
  subscribeLocalStorageKey(NEEDS_YOU_CARD_STORAGE_KEY, listener);

export const useNeedsYouCardEnabled = () =>
  useLocalStorage(NEEDS_YOU_CARD_STORAGE_KEY, false, Schema.Boolean);

export type NeedsYouCardStatus = "off" | "starting" | "on" | "failed";

export const useNeedsYouCardStatus = create<{ readonly status: NeedsYouCardStatus }>(() => ({
  status: "off",
}));
