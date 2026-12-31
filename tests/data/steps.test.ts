import { describe, expect, it } from "vitest";
import { config } from "../../src/core/config";
import { added, keysOf, measured, moved, rememberAmounts, stepped, type Amounts } from "../../src/data/steps";

const { defaults, limits, reps_by, seconds_by } = config["content/artifact_editing.json"];
const names = (steps: { text: string }[]) => steps.map(({ text }) => text);

describe("changes of steps", () => {
  it("move one step, and leave the others in order", () => {
    const steps = ["a", "b", "c"].map((text) => ({ text }));
    expect(names(moved(steps, 0, 1).steps)).toEqual(["b", "a", "c"]);
    expect(names(moved(steps, 2, 1).steps)).toEqual(["a", "c", "b"]);
  });

  it("add a step measured as the others are", () => {
    expect(added([{ text: "a", seconds: 9 }], "b")).toEqual({
      step_kind: "timed",
      steps: [
        { text: "a", seconds: 9 },
        { text: "b", seconds: defaults.seconds },
      ],
    });
    expect(added([{ text: "a", answer: "x" }], "b").steps[1]).toEqual({ text: "b" });
  });

  it("measure steps another way and back with the amounts they had, also with the same text twice", () => {
    const steps = [
      { text: "a", seconds: 9, answer: "x" },
      { text: "a", seconds: 8 },
    ];
    const amounts: Amounts = new Map();
    rememberAmounts(amounts, steps);
    const counted = measured(steps, "counted", amounts);
    expect(counted).toEqual({
      step_kind: "counted",
      steps: [
        { text: "a", reps: defaults.reps, answer: "x" },
        { text: "a", reps: defaults.reps },
      ],
    });
    rememberAmounts(amounts, counted.steps);
    expect(measured(counted.steps, "timed", amounts).steps).toEqual(steps);
    expect(measured(steps, "unmeasured", amounts).steps).toEqual([{ text: "a", answer: "x" }, { text: "a" }]);
  });

  it("change an amount by one press, within the limits", () => {
    expect(stepped({ text: "a", reps: 1 }, 1)).toEqual({ reps: 1 + reps_by });
    expect(stepped({ text: "a", reps: 1 }, -1)).toBeNull();
    expect(stepped({ text: "a", reps: limits.max_reps }, 1)).toBeNull();
    for (const { from, by } of seconds_by.slice(1))
      expect(stepped({ text: "a", seconds: from }, 1)).toEqual({ seconds: from + by });
  });

  it("name each step apart", () => {
    const keys = keysOf([{ text: "a" }, { text: "a" }, { text: "b" }]);
    expect(new Set(keys).size).toBe(3);
  });
});
