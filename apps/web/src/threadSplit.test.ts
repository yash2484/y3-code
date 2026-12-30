import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import {
  addToSplit,
  areSplitCells,
  arrangePair,
  EVEN_SPLIT_LINES,
  moveSplitLine,
  placeInSplit,
  removeFromSplit,
  splitCapacity,
  splitCellsOf,
  splitLayout,
  splitLineParts,
  splitLinesFor,
  splitNeighbour,
  splitZoneAt,
  type SplitCells,
  type SplitZone,
  type ThreadSplit,
} from "./threadSplit";

const local = EnvironmentId.make("local");
const refs = {
  A: scopeThreadRef(local, ThreadId.make("a")),
  // The same thread id on another machine is another thread.
  B: scopeThreadRef(EnvironmentId.make("remote"), ThreadId.make("a")),
  C: scopeThreadRef(local, ThreadId.make("c")),
  D: scopeThreadRef(local, ThreadId.make("d")),
  E: scopeThreadRef(local, ThreadId.make("e")),
};
type Name = keyof typeof refs;
const names = Object.keys(refs) as Name[];
const cellsOf = (text: string) => [...text].map((name) => refs[name as Name]);
const textOf = (cells: SplitCells) =>
  cells.map((cell) => names.find((name) => refs[name] === cell)).join("");
const splitOf = (text: string, width = 1400, height = 700): ThreadSplit => ({
  capacity: splitCapacity(width, height),
  cells: cellsOf(text),
});
const place = (text: string, other: Name, target: Name, zone: SplitZone) =>
  textOf(placeInSplit(splitOf(text), refs.A, refs[other], refs[target], zone));

describe("thread split", () => {
  it("adds threads up to a 2x2 grid when no place is chosen", () => {
    let text = "";
    const steps = (["B", "C", "D", "E"] as const).map((name) => {
      text = textOf(addToSplit(splitOf(text), refs.A, refs[name]));
      return text;
    });
    expect(steps).toEqual(["ABAB", "ABAC", "ABDC", "ABDC"]);
    expect(textOf(addToSplit(splitOf("ABAB"), refs.A, { ...refs.B }))).toBe("ABAB");
  });

  it("shows several threads together, the first four of more", () => {
    const together = (text: string) => textOf(splitCellsOf(cellsOf(text)));
    expect(["", "A", "AB", "ABC", "ABCD", "ABCDE"].map(together)).toEqual([
      "",
      "",
      "ABAB",
      "ABAC",
      "ABCD",
      "ABCD",
    ]);
  });

  it("puts a dropped thread on the chosen edge of the chosen pane", () => {
    expect(place("", "B", "A", "left")).toBe("BABA");
    expect(place("", "B", "A", "bottom")).toBe("AABB");
    expect(place("ABAB", "C", "A", "top")).toBe("CBAB");
    expect(place("AABB", "C", "B", "right")).toBe("AABC");
    expect(place("ABAC", "D", "A", "bottom")).toBe("ABDC");
    // A side-by-side pane is already one column wide.
    expect(place("ABAB", "C", "A", "left")).toBe("ABAB");
  });

  it("replaces a pane, or trades places with a thread already in the split", () => {
    expect(place("ABCD", "E", "C", "replace")).toBe("ABED");
    expect(place("ABCD", "D", "A", "replace")).toBe("DBCA");
    expect(place("", "B", "A", "replace")).toBe("");
    // Replacing a thread shown alone keeps the split it is not part of.
    expect(place("BCBC", "E", "A", "replace")).toBe("BCBC");
  });

  it("moves a pane to any edge its own room opens up", () => {
    expect(place("ABAB", "B", "A", "left")).toBe("BABA");
    expect(place("ABAB", "B", "A", "bottom")).toBe("AABB");
    expect(place("ABAC", "C", "A", "top")).toBe("CBAB");
    // The open thread moves too.
    expect(place("ABAC", "A", "C", "right")).toBe("BBCA");
    expect(place("ABCD", "D", "B", "top")).toBe("ADCB");
    expect(splitZoneAt(splitOf("ABAB"), refs.A, refs.B, refs.A, 0.5, 0.95)).toBe("bottom");
    expect(splitZoneAt(splitOf("ABCD"), refs.A, refs.D, refs.A, 0.05, 0.5)).toBe("replace");
  });

  it("offers only the edges that leave every pane whole", () => {
    const zone = (text: string, target: Name, x: number, y: number, width = 1400, height = 700) =>
      splitZoneAt(splitOf(text, width, height), refs.A, refs.E, refs[target], x, y);
    expect(zone("", "A", 0.1, 0.5)).toBe("left");
    expect(zone("", "A", 0.5, 0.9)).toBe("bottom");
    expect(zone("", "A", 0.5, 0.5)).toBe("replace");
    expect(zone("ABAB", "B", 0.05, 0.2)).toBe("top");
    expect(zone("ABCD", "B", 0.05, 0.05)).toBe("replace");
    expect(zone("", "A", 0.5, 0.9, 1400, 400)).toBe("replace");
    expect(zone("", "A", 0.05, 0.5, 700, 700)).toBe("replace");
  });

  it("keeps every pane in place when another member opens", () => {
    const split = splitOf("ABAC");
    const { panes } = splitLayout(split, refs.A);
    expect(panes).toEqual([
      { ref: refs.A, column: 0, row: 0, columnSpan: 1, rowSpan: 2 },
      { ref: refs.B, column: 1, row: 0, columnSpan: 1, rowSpan: 1 },
      { ref: refs.C, column: 1, row: 1, columnSpan: 1, rowSpan: 1 },
    ]);
    expect(splitLayout(split, refs.C).panes).toEqual(panes);
    expect(splitLayout(split, refs.E)).toMatchObject({ peers: [], panes: [{ ref: refs.E }] });
  });

  it("hides panes that do not fit, never the open one", () => {
    const shown = (width: number, height: number) =>
      splitLayout(splitOf("ABCD", width, height), refs.D).panes.map(
        ({ ref, column, row }) => `${textOf([ref])}${column}${row}`,
      );
    expect(shown(1400, 400)).toEqual(["A00", "D10"]);
    expect(shown(700, 700)).toEqual(["A00", "D01"]);
    expect(shown(300, 300)).toEqual(["D00"]);
    expect(shown(1400, 700)).toEqual(["A00", "B10", "C01", "D11"]);
  });

  it("closes any pane of any layout into another whole layout", () => {
    for (const text of ["ABAB", "AABB", "ABCC", "AABC", "ABAC", "ABCB", "ABCD"]) {
      const members = [...new Set(text)] as Name[];
      for (const name of members) {
        const rest = removeFromSplit(cellsOf(text), refs[name]);
        const expected = members.length === 2 ? [] : members.filter((other) => other !== name);
        expect([...new Set(textOf(rest))].toSorted()).toEqual(expected);
        expect(areSplitCells(rest)).toBe(members.length > 2);
      }
    }
  });

  it("sizes the panes of a row or column on their own without overlaps", () => {
    const panesOf = (text: string) => splitLayout(splitOf(text), refs.A).panes;
    const parts = (text: string, lines = EVEN_SPLIT_LINES) => [
      splitLineParts(panesOf(text), lines, "column"),
      splitLineParts(panesOf(text), lines, "row"),
    ];
    expect(parts("ABAB")).toEqual([[[0, 1]], []]);
    expect(parts("ABAC")).toEqual([[[0, 1]], [[1]]]);
    expect(parts("ABCC")).toEqual([[[0]], [[0, 1]]]);
    expect(parts("ABCD")).toEqual([
      [[0], [1]],
      [[0], [1]],
    ]);
    // Once the rows differ, the line between them is one piece, and the other way round.
    const top = moveSplitLine(EVEN_SPLIT_LINES, "column", [0], 30);
    expect(top).toEqual({ column: [30, 50], row: [50, 50] });
    expect(parts("ABCD", top)).toEqual([[[0], [1]], [[0, 1]]]);
    const left = moveSplitLine(EVEN_SPLIT_LINES, "row", [0], 30);
    expect(parts("ABCD", left)).toEqual([[[0, 1]], [[0], [1]]]);
    // Sizes left over from another layout never bend both lines.
    const both = moveSplitLine(top, "row", [1], 70);
    expect(splitLinesFor(panesOf("ABCD"), both)).toEqual({ column: [30, 50], row: [50, 50] });
    expect(splitLinesFor(panesOf("ABAC"), both)).toEqual({ column: [30, 30], row: [50, 70] });
  });

  it("finds the pane on each side", () => {
    const beside = (text: string, from: Name) =>
      (["left", "right", "top", "bottom"] as const)
        .map((side) => {
          const pane = splitNeighbour(splitLayout(splitOf(text), refs.A).panes, refs[from], side);
          return pane ? textOf([pane.ref]) : "-";
        })
        .join("");
    expect(beside("ABCD", "A")).toBe("-B-C");
    expect(beside("ABCD", "D")).toBe("C-B-");
    expect(beside("ABAC", "A")).toBe("-B--");
    expect(beside("ABAC", "C")).toBe("A-B-");
    expect(beside("ABCC", "C")).toBe("--A-");
  });

  it("turns a pair and leaves larger splits alone", () => {
    expect(textOf(arrangePair(cellsOf("BABA"), true))).toBe("BBAA");
    expect(textOf(arrangePair(cellsOf("AABB"), false))).toBe("ABAB");
    expect(textOf(arrangePair(cellsOf("ABAC"), true))).toBe("ABAC");
  });
});
