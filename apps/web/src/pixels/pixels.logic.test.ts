import { describe, expect, it } from "vite-plus/test";

import { isLit, type PixelStyle, strengthAt, threshold } from "./pixels.logic";

const HOME = { width: 1200, height: 480, center: 190 };
const CHAT = { width: 1200, height: 256, center: 256 };

describe("strengthAt", () => {
  it.each<PixelStyle>(["glow", "dots"])("fades %s out before the edges of its area", (style) => {
    expect(strengthAt(style, 600, HOME.center, HOME)).toBe(1);
    for (let x = 0; x <= HOME.width; x += 50) {
      expect(strengthAt(style, x, 0, HOME)).toBe(0);
      expect(strengthAt(style, x, HOME.height, HOME)).toBe(0);
      expect(strengthAt(style, x, 0, CHAT)).toBe(0);
    }
  });

  it("keeps the horizon to a band along its edge", () => {
    const top = { ...HOME, center: 0 };
    expect(strengthAt("horizon", 600, 0, top)).toBeGreaterThan(strengthAt("horizon", 0, 0, top));
    expect(strengthAt("horizon", 600, 80, top)).toBe(0);
  });
});

describe("isLit", () => {
  it("lights a share of the cells that follows the strength", () => {
    const share = (strength: number) => {
      let lit = 0;
      for (let row = 0; row < 8; row++) {
        for (let column = 0; column < 8; column++) {
          if (isLit("glow", column, row, strength)) lit++;
        }
      }
      return lit / 64;
    };
    expect([share(0), share(1)]).toEqual([0, 1]);
    expect(share(0.25)).toBeCloseTo(0.27, 1);
    expect(share(0.5)).toBeCloseTo(0.54, 1);
  });

  it("uses each threshold once", () => {
    const all = Array.from({ length: 64 }, (_, index) => threshold(index % 8, index >> 3));
    expect(new Set(all).size).toBe(64);
  });
});
