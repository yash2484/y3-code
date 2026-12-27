import { describe, expect, it } from "vite-plus/test";

import { parseProgressNotes } from "./progressNotes";

describe("parseProgressNotes", () => {
  it("reads the three-line summary in the styles agents write it", () => {
    for (const [now, next, waiting] of [
      ["Now: ", "Next: ", "Waiting on you: "],
      ["**Now:** ", "**Next:** ", "**Waiting on you:** "],
      ["- **Now**: ", "- **Next**: ", "- **Waiting on you**: "],
    ]) {
      expect(
        parseProgressNotes(
          `# Progress\n\n${now}Home page is \`built\`\n${next}Try the [app](x.md)\n${waiting}Merge?\n\n## Next up\n1. Old step`,
        ),
      ).toEqual({ now: "Home page is built", next: "Try the app", waiting: "Merge?", date: null });
    }
  });

  it("treats nothing as nothing, without falling back to older sections", () => {
    expect(
      parseProgressNotes("Now: Shipped\nNext: nothing\nWaiting on you: Nothing.\n## Next up\n- x"),
    ).toEqual({ now: "Shipped", next: null, waiting: null, date: null });
  });

  it("falls back to the current phase and the first open next step", () => {
    expect(
      parseProgressNotes(
        "# P\n\n## Current phase\n\n**Demo-ready (2026-08-19).** Merged.\n\n## Next up\n\n- [x] Done\n- [ ] Steal rulings\n",
      ),
    ).toEqual({
      now: "Demo-ready (2026-08-19). Merged.",
      next: "Steal rulings",
      waiting: null,
      date: "2026-08-19",
    });
    expect(parseProgressNotes("**Current phase:** All merged.\n").now).toBe("All merged.");
  });

  it("uses the newest entry of a dated diary", () => {
    expect(parseProgressNotes("# P\n\n## 2026-12-27 — A mirror as an object\n\nText\n")).toEqual({
      now: "A mirror as an object",
      next: null,
      waiting: null,
      date: "2026-12-27",
    });
  });

  it("reads a Next line inside the newest diary entry, not an older one", () => {
    const older = "## 2026-12-26 — Older\n\n**Next:** Old step\n";
    expect(
      parseProgressNotes(`## 2026-12-27 — A mirror\n\nText\n\n**Next:** Pick a look\n\n${older}`),
    ).toEqual({ now: "A mirror", next: "Pick a look", waiting: null, date: "2026-12-27" });
    expect(parseProgressNotes(`## 2026-12-27 — A mirror\n\n${older}`).next).toBeNull();
  });

  it("drops a last sentence that only introduces a list", () => {
    expect(
      parseProgressNotes("## Current phase\n\nHome page on a branch. It adds:\n- Cards\n").now,
    ).toBe("Home page on a branch.");
  });

  it("never guesses what waits on the user, or takes a date from a path", () => {
    expect(
      parseProgressNotes(
        "## In progress\n- [ ] waiting for the merge decision\nSpec: `docs/2026-11-22-home.md`",
      ),
    ).toEqual({ now: null, next: null, waiting: null, date: null });
    expect(parseProgressNotes("")).toEqual({ now: null, next: null, waiting: null, date: null });
  });
});
