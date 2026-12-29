import { describe, expect, it } from "vite-plus/test";

import {
  EYE_AREAS,
  type FaceMode,
  type FaceMood,
  FACE_COLORS,
  FACE_SHAPES,
  faceFor,
  facePaths,
  SHAPE_ROWS,
  showsFace,
} from "./faces.logic";

const MOODS: FaceMood[] = ["working", "asks", "done", "failed", "idle"];

/** The cells a path covers, so tests can read a drawing rather than its path text. */
function cells(path: string): string[] {
  return [...path.matchAll(/M(\d+) (\d+)h(\d+)v1h-\3z/g)].flatMap((run) =>
    Array.from({ length: Number(run[3]) }, (_, index) => `${Number(run[1]) + index},${run[2]}`),
  );
}

describe("faceFor", () => {
  it("gives a thread the same face every time", () => {
    expect(faceFor("thread-7f3a")).toEqual(faceFor("thread-7f3a"));
  });

  it("spreads many threads over every shape and color", () => {
    const faces = Array.from({ length: 6400 }, (_, index) => faceFor(`thread-${index}`));
    const counts = new Map<string, number>();
    for (const face of faces) {
      const pair = `${face.shape} ${face.color}`;
      counts.set(pair, (counts.get(pair) ?? 0) + 1);
    }
    // 100 per pair when even.
    expect(counts.size).toBe(FACE_SHAPES.length * FACE_COLORS.length);
    expect(Math.min(...counts.values())).toBeGreaterThan(60);
    expect(Math.max(...counts.values())).toBeLessThan(145);
  });
});

describe("the drawings", () => {
  it("has eight shapes in eight colors", () => {
    expect(FACE_SHAPES).toHaveLength(8);
    expect(FACE_COLORS).toHaveLength(8);
    expect(new Set(FACE_SHAPES.map((shape) => SHAPE_ROWS[shape].join())).size).toBe(8);
  });

  it.each(FACE_SHAPES)("%s is 11 by 11 with both eye areas filled", (shape) => {
    const rows = SHAPE_ROWS[shape];
    expect(rows).toHaveLength(11);
    for (const row of rows) expect(row).toMatch(/^[#.]{11}$/);
    for (const { x, y } of EYE_AREAS) {
      for (const row of rows.slice(y, y + 3)) expect(row.slice(x, x + 3)).toBe("###");
    }
  });

  it.each(FACE_SHAPES)("%s paints every body cell exactly once in every mood", (shape) => {
    const body = SHAPE_ROWS[shape].flatMap((row, y) =>
      [...row].flatMap((cell, x) => (cell === "#" ? [`${x},${y}`] : [])),
    );
    for (const mood of MOODS) {
      const painted = Object.values(facePaths(shape, mood)).flatMap(cells);
      expect(painted.toSorted()).toEqual(body.toSorted());
    }
  });

  it.each(FACE_SHAPES)("%s tells the five moods apart by its eyes", (shape) => {
    expect(new Set(MOODS.map((mood) => facePaths(shape, mood).eyes)).size).toBe(MOODS.length);
  });
});

describe("showsFace", () => {
  const shown: Record<FaceMode, FaceMood[]> = {
    all: MOODS,
    active: ["working", "asks"],
    none: [],
  };

  it.each(Object.entries(shown) as [FaceMode, FaceMood[]][])("%s", (mode, moods) => {
    expect(MOODS.filter((mood) => showsFace(mode, mood))).toEqual(moods);
  });
});
