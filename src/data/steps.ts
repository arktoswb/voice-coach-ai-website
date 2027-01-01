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

let lastId = 0;
/** Ids for new steps, never used before. */
export const newIds = (count: number): number[] => Array.from({ length: count }, () => ++lastId);

const sameStep = (a: ArtifactStep, b: ArtifactStep) =>
  a.text === b.text && a.answer === b.answer && a.seconds === b.seconds && a.reps === b.reps;

/**
 * Ids for steps that changed outside the editor, as when a save failed or an artifact was
 * read again: each step takes the id of the one it was. That is the same one, else one with
 * its text, else, when none came or went, the one in its place. The editor's own changes
 * carry the ids themselves, since two steps can look alike.
 */
export function idsAfter(before: { ids: number[]; steps: ArtifactStep[] }, steps: ArtifactStep[]): number[] {
  const ids: (number | undefined)[] = steps.map((step, at) =>
    before.steps[at] && sameStep(before.steps[at], step) ? before.ids[at] : undefined,
  );
  const free = new Set(before.ids.filter((id) => !ids.includes(id)));
  const take = (matches: (was: ArtifactStep, step: ArtifactStep, wasAt: number, at: number) => boolean) =>
    steps.forEach((step, at) => {
      if (ids[at] !== undefined) return;
      const wasAt = before.steps.findIndex(
        (was, index) => free.has(before.ids[index]) && matches(was, step, index, at),
      );
      if (wasAt < 0) return;
      ids[at] = before.ids[wasAt];
      free.delete(before.ids[wasAt]);
    });
  take(sameStep);
  take((was, step) => was.text === step.text);
  if (steps.length === before.steps.length) take((_was, _step, wasAt, at) => wasAt === at);
  return ids.map((id) => id ?? newIds(1)[0]);
}

type Amount = Pick<ArtifactStep, "seconds" | "reps">;
/** The amounts steps had, by their ids, so measuring them another way and back loses none. */
export type Amounts = Map<number, Amount>;

export function rememberAmounts(amounts: Amounts, ids: number[], steps: ArtifactStep[]): void {
  steps.forEach(({ seconds, reps }, index) => {
    const now: Amount = { ...(seconds === undefined ? {} : { seconds }), ...(reps === undefined ? {} : { reps }) };
    amounts.set(ids[index], { ...amounts.get(ids[index]), ...now });
  });
}

/** had is the amounts each step had before, where known. */
export function measured(steps: ArtifactStep[], kind: StepKind, had: (Amount | undefined)[] = []): StepsChange {
  return {
    step_kind: kind,
    steps: steps.map(({ text, answer }, index) => {
      const step: ArtifactStep = answer === undefined ? { text } : { text, answer };
      if (kind === "timed") step.seconds = had[index]?.seconds ?? defaults.seconds;
      if (kind === "counted") step.reps = had[index]?.reps ?? defaults.reps;
      return step;
    }),
  };
}

/** kind says how the new one is measured where no step does yet. */
export function added(steps: ArtifactStep[], text: string, step_kind = kindOf(steps)): StepsChange {
  return { step_kind, steps: [...steps, ...measured([{ text }], step_kind).steps] };
}

/** A list, of steps or of their ids, with one in another place. */
export function moved<T>(list: T[], from: number, to: number): T[] {
  const next = list.filter((_, index) => index !== from);
  next.splice(to, 0, list[from]);
  return next;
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
