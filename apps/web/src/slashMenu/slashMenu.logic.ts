import type { ComposerCommandItem } from "../components/chat/ComposerCommandMenu";

export type SlashSection = "skills" | "commands";
export type SlashMenuItem = Extract<
  ComposerCommandItem,
  { type: "slash-command" | "provider-slash-command" | "skill" | "slash-section" }
>;
type SlashPick = Exclude<SlashMenuItem, { type: "slash-section" }>;

/** The row that leads back from one whole section to both. */
export const SLASH_BACK_ID = "slash-section:back";
const SHOWN_PER_SECTION = 4;
const REMEMBERED_PICKS = 100;

const nameOf = (item: SlashPick) =>
  item.type === "skill"
    ? item.skill.name
    : item.type === "slash-command"
      ? item.command
      : item.command.name;

/** Without the provider, so a skill keeps its place when the model changes. */
export const slashPickKey = (item: SlashPick) =>
  `${item.type === "skill" ? "skill" : "command"}:${nameOf(item)}`;

/** Newest first. Old picks drop out, so the order follows what is used now. */
export const addSlashPick = (picks: readonly string[], key: string) =>
  [key, ...picks].slice(0, REMEMBERED_PICKS);

export const slashSectionOf = (item: SlashMenuItem): SlashSection =>
  item.type === "slash-section" ? item.section : item.type === "skill" ? "skills" : "commands";

function byUse(picks: readonly string[]) {
  const uses = new Map<string, number>();
  for (const key of picks) uses.set(key, (uses.get(key) ?? 0) + 1);
  const usesOf = (item: SlashPick) => uses.get(slashPickKey(item)) ?? 0;
  const lastUse = (item: SlashPick) => picks.indexOf(slashPickKey(item));
  return (a: SlashPick, b: SlashPick) =>
    usesOf(b) - usesOf(a) || (usesOf(a) === 0 ? 0 : lastUse(a) - lastUse(b));
}

/** The name typed in full, then names that start with it, then everything else that matches. */
function matchTier(item: SlashPick, query: string) {
  const name = nameOf(item).toLowerCase();
  return name === query ? 0 : name.startsWith(query) ? 1 : 2;
}

/**
 * Groups the matches of the `/` menu into skills and commands, what is used most first. A long
 * section shows its first few and a row that opens the rest.
 */
export function arrangeSlashMenu(
  matches: readonly SlashPick[],
  input: {
    readonly query: string;
    readonly picks: readonly string[];
    readonly openSection: SlashSection | null;
    readonly allLabel: Readonly<Record<SlashSection, string>>;
  },
): SlashMenuItem[] {
  const { openSection, picks } = input;
  const query = input.query.trim().toLowerCase();
  const compareUse = byUse(picks);
  const ordered = matches.toSorted((a, b) => {
    if (query === "") return compareUse(a, b);
    const tier = matchTier(a, query);
    return tier - matchTier(b, query) || (tier === 2 ? 0 : compareUse(a, b));
  });
  const inSection = (section: SlashSection) =>
    ordered.filter((item) => slashSectionOf(item) === section);
  const row = (id: string, section: SlashSection, isOpen: boolean): SlashMenuItem => ({
    id,
    type: "slash-section",
    section,
    isOpen,
    label: input.allLabel[section],
    description: "",
  });
  if (openSection !== null && inSection(openSection).length > 0) {
    return [row(SLASH_BACK_ID, openSection, true), ...inSection(openSection)];
  }
  const first = query !== "" && ordered[0] ? slashSectionOf(ordered[0]) : "skills";
  const sections: SlashSection[] =
    first === "skills" ? ["skills", "commands"] : ["commands", "skills"];
  const isOnlySection = sections.some((section) => inSection(section).length === 0);
  return sections.flatMap((section) => {
    const items = inSection(section);
    // A row that opens a single hidden item would take the place of that item.
    if (isOnlySection || items.length <= SHOWN_PER_SECTION + 1) return items;
    return [...items.slice(0, SHOWN_PER_SECTION), row(`slash-section:${section}`, section, false)];
  });
}

/** Splits a label around the first place the typed text is in it. */
export function splitAtMatch(label: string, query: string) {
  const typed = query.trim();
  const start = typed === "" ? -1 : label.toLowerCase().indexOf(typed.toLowerCase());
  if (start < 0) return null;
  const end = start + typed.length;
  return [label.slice(0, start), label.slice(start, end), label.slice(end)] as const;
}
