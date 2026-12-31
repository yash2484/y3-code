import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { beforeEach, describe, expect, it } from "vite-plus/test";

import { appAtomRegistry } from "./rpc/atomRegistry";
import { splitCellsAtom, splitMembers } from "./threadSplit";
import { closeSplit, planSplitLeave, splitTogether } from "./threadSplitStore";

const refOf = (name: string) =>
  scopeThreadRef(EnvironmentId.make("environment"), ThreadId.make(name));
const [one, two, three] = [refOf("one"), refOf("two"), refOf("three")];
const members = () =>
  splitMembers(appAtomRegistry.get(splitCellsAtom)).map((member) => member.threadId);

describe("planSplitLeave", () => {
  beforeEach(() => splitTogether([one, two, three]));

  it("gives back only its own pane when another one was closed meanwhile", () => {
    const leave = planSplitLeave(two)!;
    closeSplit(three);
    leave.leave();
    expect(members()).toEqual([]);
    leave.restore();
    expect(members()).toEqual(["one", "two"]);
  });

  it("gives the pane back when the thread's page closed it first", () => {
    const leave = planSplitLeave(two)!;
    closeSplit(two);
    leave.leave();
    leave.restore();
    expect(members()).toEqual(["one", "two", "three"]);
  });

  it("leaves a split that changed after the pane closed", () => {
    const leave = planSplitLeave(two)!;
    leave.leave();
    splitTogether([one, refOf("four")]);
    leave.restore();
    expect(members()).toEqual(["one", "four"]);
  });

  it("gives back several panes in either order of undo", () => {
    for (const order of [[0, 1] as const, [1, 0] as const]) {
      splitTogether([one, two, three]);
      const first = planSplitLeave(two)!;
      first.leave();
      const second = planSplitLeave(one)!;
      second.leave();
      for (const index of order) [first, second][index]!.restore();
      expect(members()).toEqual(["one", "two", "three"]);
    }
  });
});
