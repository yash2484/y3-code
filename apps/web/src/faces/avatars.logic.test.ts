import { describe, expect, it } from "vite-plus/test";

import { AVATAR_STYLES, avatarLayers, TEAM_COLORS } from "./avatars.logic";
import { PANEL_COLORS } from "./balls.logic";
import { BALLER_LOOKS, BALLER_SKINS } from "./ballers.logic";
import { FACE_COLORS, type FaceMood } from "./faces.logic";
import { BOARDS } from "./hoops.logic";
import { JERSEY_NUMBERS, JERSEY_TRIMS } from "./jerseys.logic";
import { idleGray } from "./pixels.logic";

const MOODS: FaceMood[] = ["working", "asks", "done", "failed", "idle"];
const SEEDS = Array.from({ length: 60 }, (_, index) => `thread-${index}`);

/** The cells of an avatar and their colors, so tests can read a drawing rather than its paths. */
function pixels(layers: ReturnType<typeof avatarLayers>): Array<[string, string]> {
  return layers.flatMap(({ d, fill }) =>
    [...d.matchAll(/M(\d+) (\d+)h(\d+)v1h-\3z/g)].flatMap((run) =>
      Array.from({ length: Number(run[3]) }, (_, index): [string, string] => [
        `${Number(run[1]) + index},${run[2]}`,
        fill,
      ]),
    ),
  );
}

describe.each(AVATAR_STYLES)("%s", (style) => {
  it("gives a thread the same avatar every time, whatever its mood was before", () => {
    const first = avatarLayers(style, "thread-7f3a", "working");
    avatarLayers(style, "thread-7f3a", "idle");
    expect(avatarLayers(style, "thread-7f3a", "working")).toEqual(first);
  });

  it("tells the five moods apart without their colors", () => {
    for (const seed of SEEDS) {
      const outlines = MOODS.map((mood) => {
        const cells = pixels(avatarLayers(style, seed, mood));
        // Each color is replaced by the first cell that has it.
        const names = new Map<string, string>();
        for (const [cell, fill] of cells.toSorted()) if (!names.has(fill)) names.set(fill, cell);
        return cells
          .toSorted()
          .map(([cell, fill]) => `${cell}=${names.get(fill)}`)
          .join();
      });
      expect(new Set(outlines).size).toBe(MOODS.length);
    }
  });

  it("stays inside its 11 by 11 cells and paints each at most once", () => {
    for (const seed of SEEDS) {
      for (const mood of MOODS) {
        const cells = pixels(avatarLayers(style, seed, mood)).map(([cell]) => cell);
        expect(new Set(cells).size).toBe(cells.length);
        for (const cell of cells) expect(cell).toMatch(/^(\d|10),(\d|10)$/);
      }
    }
  });

  it("is gray only when idle", () => {
    const isGray = (color: string) => color === idleGrayOf(color);
    for (const seed of SEEDS) {
      const colored = MOODS.map((mood) =>
        avatarLayers(style, seed, mood).some(({ fill }) => !isGray(fill)),
      );
      expect(colored).toEqual([true, true, true, true, style === "critters"]);
    }
  });
});

const idleGrayOf = (color: string) => `#${color.slice(1, 3).repeat(3)}`;

describe("variety", () => {
  it.each([
    { style: "ballers", count: BALLER_LOOKS.length * BALLER_SKINS.length * TEAM_COLORS.length },
    { style: "hoops", count: BOARDS.length * TEAM_COLORS.length },
    {
      style: "jerseys",
      count: JERSEY_NUMBERS.length * JERSEY_TRIMS.length * FACE_COLORS.length,
    },
    { style: "balls", count: PANEL_COLORS.length * FACE_COLORS.length },
  ] as const)("gives $style $count different avatars, all in use", ({ style, count }) => {
    // 15 threads for each, so that a missing one is not bad luck.
    const threads = Array.from({ length: count * 15 }, (_, index) => `thread-${index}`);
    const seen = new Set(
      threads.map((seed) => JSON.stringify(avatarLayers(style, seed, "working"))),
    );
    expect(seen.size).toBe(count);
  });
});

it("marks a failed hoop with a color of its own, not only by where the ball is", () => {
  const colorsOf = (mood: FaceMood) => avatarLayers("hoops", "a", mood).map((layer) => layer.fill);
  const working = colorsOf("working");
  expect(colorsOf("failed").every((color) => working.includes(color))).toBe(false);
});

it("keeps an idle avatar's darkest color visible on a black sidebar", () => {
  expect(idleGray("#000000")).toBe("#1c1c1c");
});
