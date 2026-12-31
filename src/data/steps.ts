// Changes of an artifact's steps, as the editor on its page makes them. The service
// measures all steps of an artifact one way, its step_kind, and drops a step measured
// another way, so the two always change together.

import { config } from "../core/config";
import type { ArtifactStep } from "./shapes";

const { defaults, limits, reps_by, seconds_by } = config["content/artifact_editing.json"];

export type StepKind = "timed" | "counted" | "unmeasured";

export interface StepsChange {
  steps: ArtifactStep[];
  step_kind: StepKind;
}

export function kindOf(steps: ArtifactStep[]): StepKind {
  const [first] = steps;
  return first?.seconds !== undefined ? "timed" : first?.reps !== undefined ? "counted" : "unmeasured";
}

/** A name for each step that stays with it as it moves: its text, and which of those with that text it is. */
export function keysOf(steps: ArtifactStep[]): string[] {
  const seen = new Map<string, number>();
  return steps.map(({ text }) => {
    const nth = (seen.get(text) ?? 0) + 1;
    seen.set(text, nth);
    return `${nth} ${text}`;
  });
}

type Amount = Pick<ArtifactStep, "seconds" | "reps">;
/** The amounts steps had, so measuring them another way and back loses none. */
export type Amounts = Map<string, Amount>;

export function rememberAmounts(amounts: Amounts, steps: ArtifactStep[]): void {
  const keys = keysOf(steps);
  steps.forEach(({ seconds, reps }, index) => {
    const now: Amount = { ...(seconds === undefined ? {} : { seconds }), ...(reps === undefined ? {} : { reps }) };
    amounts.set(keys[index], { ...amounts.get(keys[index]), ...now });
  });
}

export function measured(steps: ArtifactStep[], kind: StepKind, amounts: Amounts): StepsChange {
  const keys = keysOf(steps);
  return {
    step_kind: kind,
    steps: steps.map(({ text, answer }, index) => {
      const step: ArtifactStep = answer === undefined ? { text } : { text, answer };
      const had = amounts.get(keys[index]);
      if (kind === "timed") step.seconds = had?.seconds ?? defaults.seconds;
      if (kind === "counted") step.reps = had?.reps ?? defaults.reps;
      return step;
    }),
  };
}

export function added(steps: ArtifactStep[], text: string): StepsChange {
  const step_kind = kindOf(steps);
  return { step_kind, steps: [...steps, ...measured([{ text }], step_kind, new Map()).steps] };
}

export function moved(steps: ArtifactStep[], from: number, to: number): StepsChange {
  const next = steps.filter((_, index) => index !== from);
  next.splice(to, 0, steps[from]);
  return { step_kind: kindOf(steps), steps: next };
}

/** The amount one press later, or null where it can go no further. */
export function stepped(step: ArtifactStep, direction: 1 | -1): Amount | null {
  const { seconds, reps } = step;
  const [now, by, most] =
    seconds !== undefined
      ? [seconds, seconds_by.findLast(({ from }) => from <= seconds)!.by, limits.max_seconds]
      : [reps ?? 0, reps_by, limits.max_reps];
  const next = now + direction * by;
  if (next < 1 || next > most) return null;
  return seconds !== undefined ? { seconds: next } : { reps: next };
}
