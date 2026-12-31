// oxlint-disable effecttsgo/node-builtin-import -- reads the app's own source files.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import { Check, CheckIcon } from "lucide-react";
import { describe, expect, it } from "vite-plus/test";

import * as Ours from "./appIcons.generated";

const SRC = NodePath.resolve(import.meta.dirname, "..");
const drawn = new Set(
  [
    ...NodeFS.readFileSync(NodePath.join(import.meta.dirname, "appIcons.generated.ts"), "utf8")
      // Both names of each icon: `export { CheckIcon as Check };`
      .matchAll(/export \{ (\w+) as (\w+) \};/g),
  ].flatMap(([, long, short]) => [long!, short!]),
);

// Phosphor has one drawing for several of these, or none.
const LUCIDE_ON_PURPOSE = [
  "AlarmClockOff",
  "CalendarArrowDown",
  "CalendarArrowUp",
  "CircleDotDashed",
  "FileDiff",
  "FlaskConicalOff",
  "FolderCode",
  "FolderGit",
  "FolderGit2",
  "FolderSearch",
  "GitBranchPlus",
  "GitPullRequestArrow",
  "GitPullRequestClosed",
  "GitPullRequestDraft",
  "MessageCircleQuestion",
  "MessageSquareDashed",
  "MessageSquarePlus",
  "MessageSquareWarning",
  "OctagonX",
  "PackageOpen",
  "PackagePlus",
  "PanelBottom",
  "Rows3",
  "TextWrap",
  "Ungroup",
  "UserLock",
  "WrapText",
  // Not an icon: draws T3 Code's own ones.
  "createLucide",
];

describe("app icons", () => {
  it("replaces lucide-react in the app's own files", () => {
    expect(CheckIcon).toBe(Ours.CheckIcon);
    expect(Check).toBe(Ours.CheckIcon);
  });

  // Fails when a T3 Code release brings an icon that has no Phosphor drawing yet. Add it to
  // scripts/generate-phosphor-icons.ts, or here if Phosphor has nothing that says the same.
  it("has a drawing for every icon in use, except the known ones", () => {
    const missing = new Set<string>();
    for (const file of NodeFS.readdirSync(SRC, { recursive: true, encoding: "utf8" })) {
      if (!/\.tsx?$/.test(file) || /\.test\.tsx?$/.test(file) || file.startsWith("icons")) continue;
      const code = NodeFS.readFileSync(NodePath.join(SRC, file), "utf8");
      for (const [, names] of code.matchAll(/import \{([^}]*)\} from "lucide-react"/g)) {
        for (const entry of names!.split(",")) {
          const name = entry.trim().split(" as ")[0]!;
          if (name === "" || name.startsWith("type ") || drawn.has(name)) continue;
          missing.add(name.replace(/Icon$/, ""));
        }
      }
    }
    expect([...missing].toSorted()).toEqual(LUCIDE_ON_PURPOSE);
  });
});
