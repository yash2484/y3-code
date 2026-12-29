export type FaceMood = "working" | "asks" | "done" | "failed" | "idle";
export type FaceMode = "all" | "active" | "none";

export const FACE_SHAPES = [
  "ghost",
  "cat",
  "block",
  "bot",
  "gem",
  "shroom",
  "beetle",
  "crown",
] as const;
export type FaceShape = (typeof FACE_SHAPES)[number];

// prettier-ignore
export const SHAPE_ROWS: Record<FaceShape, readonly string[]> = {
  ghost: ["...#####...", ".#########.", ".#########.", "###########", "###########", "###########", "###########", "###########", "###########", "###########", "##.##.##.##"],
  cat: ["##.......##", "####...####", "###########", "###########", "###########", "###########", "###########", "###########", ".#########.", ".#########.", "...#####..."],
  block: [".#########.", "###########", "###########", "###########", "###########", "###########", "###########", "###########", "###########", ".#########.", "..##...##.."],
  bot: [".....#.....", ".....#.....", ".#########.", "###########", "###########", "###########", "###########", "###########", "###########", "###########", ".#########."],
  gem: [".....#.....", "....###....", "..#######..", ".#########.", "###########", "###########", "###########", ".#########.", "..#######..", "....###....", ".....#....."],
  shroom: ["...#####...", ".#########.", "###########", "###########", "###########", "###########", "###########", "...#####...", "...#####...", "..#######..", "..#######.."],
  beetle: [".##.....##.", "...#...#...", "...#####...", ".#########.", "###########", ".#########.", "###########", ".#########.", "###########", "..#######..", "...#...#..."],
  crown: ["#....#....#", "##..###..##", "###.###.###", "###########", "###########", "###########", "###########", "###########", ".#########.", "..#######..", "..##...##.."],
};

/** Top left corners of the two 3 by 3 areas the eyes are cut from. */
export const EYE_AREAS = [
  { x: 2, y: 4 },
  { x: 6, y: 4 },
] as const;

const EYES: Record<FaceMood, ReadonlyArray<readonly [number, number]>> = {
  working: [
    [1, 1],
    [1, 2],
  ],
  asks: [
    [0, 0],
    [1, 0],
    [2, 0],
    [0, 1],
    [2, 1],
    [0, 2],
    [1, 2],
    [2, 2],
  ],
  done: [
    [1, 0],
    [0, 1],
    [2, 1],
  ],
  failed: [
    [0, 0],
    [2, 0],
    [1, 1],
    [0, 2],
    [2, 2],
  ],
  idle: [
    [0, 1],
    [1, 1],
    [2, 1],
  ],
};

export const FACE_COLORS = [
  "blue",
  "teal",
  "lime",
  "tan",
  "orange",
  "pink",
  "magenta",
  "violet",
] as const;
export type FaceColor = (typeof FACE_COLORS)[number];

export interface FaceTint {
  readonly light: string;
  readonly base: string;
  readonly dark: string;
}

function tint(base: string): FaceTint {
  const mix = (share: number, other: number) =>
    `#${[1, 3, 5]
      .map((start) => {
        const channel = Number.parseInt(base.slice(start, start + 2), 16);
        return Math.round(channel * share + other * (1 - share))
          .toString(16)
          .padStart(2, "0");
      })
      .join("")}`;
  return { light: mix(0.62, 255), base, dark: mix(0.68, 0) };
}

export const FACE_TINTS: Record<FaceColor, FaceTint> = {
  blue: tint("#4f8cff"),
  teal: tint("#2dd4bf"),
  lime: tint("#77b81f"),
  tan: tint("#b98a68"),
  orange: tint("#fb923c"),
  pink: tint("#f472b6"),
  magenta: tint("#cf4fe0"),
  violet: tint("#a78bfa"),
};
export const IDLE_TINT = tint("#71717a");
export const EYE_COLOR = "#0b0b0f";

/** FNV-1a, then mixed so that ids differing in one character land far apart. */
function hash(seed: string): number {
  let value = 0x811c9dc5;
  for (let index = 0; index < seed.length; index++) {
    value = Math.imul(value ^ seed.charCodeAt(index), 0x01000193);
  }
  value = Math.imul(value ^ (value >>> 16), 0x85ebca6b);
  value = Math.imul(value ^ (value >>> 13), 0xc2b2ae35);
  return (value ^ (value >>> 16)) >>> 0;
}

export function faceFor(seed: string): { shape: FaceShape; color: FaceColor } {
  const value = hash(seed);
  return {
    shape: FACE_SHAPES[value % FACE_SHAPES.length]!,
    color: FACE_COLORS[(value >>> 8) % FACE_COLORS.length]!,
  };
}

export function showsFace(mode: FaceMode, mood: FaceMood): boolean {
  return mode === "all" || (mode === "active" && (mood === "working" || mood === "asks"));
}

/** 4x4 ordered dithering between the lit upper left and the shaded lower right. */
const DITHER = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

function shadeAt(x: number, y: number): keyof FaceTint {
  const light = 1 - Math.hypot(x - 3, y - 2) / 10.5;
  const threshold = (DITHER[y & 3]![x & 3]! + 0.5) / 16;
  if (light > 0.35 + threshold * 0.5) return "light";
  return light < 0.1 + threshold * 0.35 ? "dark" : "base";
}

export interface FacePaths {
  readonly light: string;
  readonly base: string;
  readonly dark: string;
  readonly eyes: string;
}

function draw(shape: FaceShape, mood: FaceMood): FacePaths {
  const holes = new Set(
    EYE_AREAS.flatMap((area) => EYES[mood].map(([x, y]) => `${area.x + x},${area.y + y}`)),
  );
  const paths = { light: "", base: "", dark: "", eyes: "" };
  SHAPE_ROWS[shape].forEach((row, y) => {
    const layers = [...row].map((cell, x) => {
      if (cell !== "#") return null;
      return holes.has(`${x},${y}`) ? "eyes" : shadeAt(x, y);
    });
    let start = 0;
    for (let x = 1; x <= layers.length; x++) {
      const layer = layers[start];
      if (layers[x] === layer) continue;
      if (layer) paths[layer] += `M${start} ${y}h${x - start}v1h-${x - start}z`;
      start = x;
    }
  });
  return paths;
}

const drawn = new Map<string, FacePaths>();

/** One path per color, drawn once per shape and mood and shared by every face after that. */
export function facePaths(shape: FaceShape, mood: FaceMood): FacePaths {
  const key = `${shape} ${mood}`;
  let paths = drawn.get(key);
  if (!paths) drawn.set(key, (paths = draw(shape, mood)));
  return paths;
}
