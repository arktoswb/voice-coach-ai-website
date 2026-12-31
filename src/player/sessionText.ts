// What the coach writes in the Session Log when a session ends: the artifact and the
// playing time, then a line for each step with what was done and the time spent on it, and
// for a question the answer heard and the right one.
// The user can change it later like any entry. The words are in text.json, under player.log.

import { duration, stepAmount } from "../core/format";
import { text } from "../core/text";
import type { Artifact } from "../data/shapes";
import type { StepSpent } from "./player";

/** An answer inside a line, without the end of its sentence. */
const bare = (answer: string) => answer.trim().replace(/[.!]+$/, "");

function stepLine(step: Artifact["document"]["steps"][number], { seconds, answer }: StepSpent): string {
  const spent = Math.round(seconds);
  const parts: string[] = [];
  if (step.seconds !== undefined && spent < step.seconds)
    // Cut short: what was done of what was planned.
    parts.push(text("player.log.part", { spent: duration(spent), planned: duration(step.seconds) }));
  else {
    if (step.reps !== undefined) parts.push(stepAmount(step)!);
    if (spent > 0) parts.push(duration(spent));
  }
  if (step.answer) {
    const expected = bare(step.answer);
    if (!answer) parts.push(text("player.log.answer", { answer: expected }));
    else if (answer.right) parts.push(text("player.log.right", { said: bare(answer.said) }));
    else parts.push(text("player.log.not_matched", { said: bare(answer.said), answer: expected }));
  }
  return parts.length === 0 ? step.text : text("player.log.step", { step: step.text, detail: parts.join(", ") });
}

/** Never longer than maxLength: the steps that do not fit are counted in the last line. */
export function sessionText(
  { title, steps }: Artifact["document"],
  { seconds, steps: done }: { seconds: number; steps: StepSpent[] },
  maxLength: number,
): string {
  const head = text("player.log.title", { title, duration: duration(seconds) });
  const lines = done.map((spent) => stepLine(steps[spent.index], spent));
  const whole = [head, ...lines].join("\n");
  if (whole.length <= maxLength) return whole;
  const more = (count: number) => text("player.log.more", { count });
  const room = maxLength - more(lines.length).length - 1;
  let result = head;
  let shown = 0;
  while (shown < lines.length && result.length + 1 + lines[shown].length <= room) result += `\n${lines[shown++]}`;
  return `${result}\n${more(lines.length - shown)}`.slice(0, maxLength);
}
