import { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import { describe, expect, it } from "vite-plus/test";

import {
  addSlashPick,
  arrangeSlashMenu,
  slashPickKey,
  splitAtMatch,
  type SlashMenuItem,
} from "./slashMenu.logic";

const provider = ProviderDriverKind.make("claudeAgent");
const skill = (name: string) =>
  ({
    id: `skill:${name}`,
    type: "skill",
    provider,
    skill: { name, path: `/skills/${name}/SKILL.md`, enabled: true },
    label: name,
    description: "",
  }) satisfies SlashMenuItem;
const command = (name: string) =>
  ({
    id: `command:${name}`,
    type: "provider-slash-command",
    provider,
    command: { name },
    label: `/${name}`,
    description: "",
  }) satisfies SlashMenuItem;

const skills = ["benchmark", "brainstorming", "humanizer", "impeccable", "prototype", "research"];
const commands = ["model", "compact", "clear", "fork", "side", "review"];
const all = [...commands.map(command), ...skills.map(skill)];
const arrange = (
  items: Parameters<typeof arrangeSlashMenu>[0],
  options: Partial<Parameters<typeof arrangeSlashMenu>[1]> = {},
) =>
  arrangeSlashMenu(items, {
    query: "",
    picks: [],
    openSection: null,
    allLabel: { skills: "All skills", commands: "All commands" },
    ...options,
  }).map((item) => item.label);

describe("arrangeSlashMenu", () => {
  it("shows four of each section and a row for the rest, skills first", () => {
    expect(arrange(all)).toEqual([
      "benchmark",
      "brainstorming",
      "humanizer",
      "impeccable",
      "All skills",
      "/model",
      "/compact",
      "/clear",
      "/fork",
      "All commands",
    ]);
  });

  it("puts what is used most first, and the newer of two used equally often", () => {
    const picks = ["skill:research", "skill:prototype", "skill:impeccable", "skill:impeccable"];
    expect(arrange(all, { picks }).slice(0, 4)).toEqual([
      "impeccable",
      "research",
      "prototype",
      "benchmark",
    ]);
  });

  it("opens one section whole, with the way back on top", () => {
    expect(arrange(all, { openSection: "skills" })).toEqual(["All skills", ...skills]);
  });

  it("shows everything when there is only one section, or one item more than fits", () => {
    expect(arrange(skills.map(skill))).toEqual(skills);
    const five = [...skills.slice(0, 5).map(skill), command("model")];
    expect(arrange(five)).toEqual([...skills.slice(0, 5), "/model"]);
  });

  it("starts with the section of the best match, whatever is used most", () => {
    const matches = [skill("codebase-design"), command("code"), skill("decode")];
    const picks = ["skill:decode", "skill:decode"];
    expect(arrange(matches, { query: "code", picks })).toEqual([
      "/code",
      "codebase-design",
      "decode",
    ]);
  });

  it("orders names that start with the typed text by use", () => {
    const matches = [skill("benchmark"), skill("brainstorming")];
    expect(arrange(matches, { query: "b", picks: ["skill:brainstorming"] })).toEqual([
      "brainstorming",
      "benchmark",
    ]);
  });
});

it("remembers the newest hundred picks", () => {
  const picks = Array.from({ length: 100 }, (_, index) => `skill:${index}`);
  const next = addSlashPick(picks, slashPickKey(command("model")));
  expect(next).toHaveLength(100);
  expect(next.slice(0, 2)).toEqual(["command:model", "skill:0"]);
  expect(next.at(-1)).toBe("skill:98");
});

it("marks the typed part of a name", () => {
  expect(splitAtMatch("Diagnosing Bugs", "bug")).toEqual(["Diagnosing ", "Bug", "s"]);
  expect(splitAtMatch("Impeccable", "design")).toBeNull();
  expect(splitAtMatch("Impeccable", "")).toBeNull();
});
