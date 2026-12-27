/** What a project's PROGRESS.md says about where it stands. */
export interface ProgressNotes {
  readonly now: string | null;
  readonly next: string | null;
  /** Only ever what the notes say outright; a guess here would invent work for the user. */
  readonly waiting: string | null;
  /** The first date the notes give near the top, as YYYY-MM-DD. */
  readonly date: string | null;
}

const MAX_LENGTH = 240;
const TOP_LINES = 40;
const DATED_HEADING = /^##\s+20\d\d-\d\d-\d\d\b[\s:–—-]*/;
const NOTHING = /^(?:nothing|none|n\/a|-|–|—)?[.\s]*$/i;

/** One line of Markdown as plain text. */
function plain(line: string): string | null {
  const text = line
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\*\*|__|`/g, "")
    // "It adds:" says nothing without the list below it.
    .replace(/(?<=[.!?])\s+[^.!?]*:\s*$/, "")
    .trim();
  if (NOTHING.test(text)) return null;
  return text.length > MAX_LENGTH ? `${text.slice(0, MAX_LENGTH).trimEnd()}…` : text;
}

/** The first line of text under the first heading that matches. */
function underHeading(lines: ReadonlyArray<string>, heading: RegExp): string | null {
  const start = lines.findIndex((line) => /^#{1,4}\s/.test(line) && heading.test(line));
  if (start === -1) return null;
  for (const line of lines.slice(start + 1)) {
    if (/^#{1,4}\s/.test(line)) return null;
    // A finished item is not what comes next.
    if (/^\s*[-*+]\s+\[[xX]\]/.test(line) || /^\s*(?:>|\||```|---)/.test(line)) continue;
    const text = plain(line);
    if (text !== null) return text;
  }
  return null;
}

export function parseProgressNotes(contents: string): ProgressNotes {
  const lines = contents.split(/\r?\n/);
  const entries = lines.flatMap((line, index) => (DATED_HEADING.test(line) ? [index] : []));
  // In a diary, only the newest entry is current.
  const top = lines.slice(0, Math.min(TOP_LINES, entries[1] ?? TOP_LINES));
  const labelled = (label: string) => {
    const pattern = new RegExp(`^[\\s>*_-]*${label}[*_]*\\s*:[*_]*\\s*(.*)$`, "i");
    const line = top.find((candidate) => pattern.test(candidate));
    return line === undefined ? undefined : plain(pattern.exec(line)![1]!);
  };
  const now = labelled("Now");
  const next = labelled("Next");
  const waiting = labelled("Waiting on (?:you|me)");
  // Dates inside a path or file name say nothing about the notes.
  const date =
    top.map((line) => /(?<![\w/-])20\d\d-[01]\d-[0-3]\d(?![\w-])/.exec(line)?.[0]).find(Boolean) ??
    null;
  if (now !== undefined) return { now, next: next ?? null, waiting: waiting ?? null, date };
  const dated = top.find((line) => DATED_HEADING.test(line));
  return {
    now:
      labelled("Current phase") ??
      underHeading(lines, /current phase/i) ??
      (dated ? plain(dated.replace(DATED_HEADING, "")) : null),
    next:
      next === undefined ? underHeading(lines, /^#+\s+(?:next(?: up| steps?)?|up next)\b/i) : next,
    waiting: waiting ?? null,
    date,
  };
}
