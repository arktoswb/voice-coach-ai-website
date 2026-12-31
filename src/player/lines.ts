// What the coach says, from the words in configs/content/text.json.

import { text } from "../core/text";
import type { ArtifactStep } from "../data/shapes";
import { wordFor } from "./commands";

/** Text as a sentence, which the voice paces itself by. */
const sentence = (words: string) => (/[.!?]$/.test(words.trim()) ? words.trim() : `${words.trim()}.`);

const counted = (key: string, count: number) => text(`${key}_${count === 1 ? "one" : "many"}`, { count });

function spokenTime(seconds: number): string {
  const parts = [
    ["player.say.minutes", Math.floor(seconds / 60)],
    ["player.say.seconds", seconds % 60],
  ] as const;
  return parts
    .filter(([, count]) => count > 0)
    .map(([key, count]) => counted(key, count))
    .join(" ");
}

/** first: the session starts with this step. listening says the microphone works, so the coach may tell what to say. */
export function stepLine(step: ArtifactStep, options: { first: boolean; listening: boolean }): string {
  // A question is only asked: its time after it would sound like a part of it.
  if (step.seconds !== undefined) {
    if (step.answer) return sentence(step.text);
    const line = text("player.say.timed", { step: sentence(step.text), amount: spokenTime(step.seconds) });
    return options.first ? `${line} ${text("player.say.go")}` : line;
  }
  const said =
    step.reps === undefined
      ? sentence(step.text)
      : text("player.say.counted", { step: sentence(step.text), amount: counted("amounts.reps", step.reps) });
  // Only once: on every step it would drown the steps themselves.
  if (!options.first || !options.listening) return said;
  if (step.answer) return `${said} ${text("player.say.answer_reminder", { word: wordFor("next") })}`;
  return step.reps === undefined
    ? `${said} ${text("player.say.next_reminder", { word: wordFor("next") })}`
    : `${said} ${text("player.say.done_reminder", { word: wordFor("done") })}`;
}

export const readyLine = (step: ArtifactStep): string => text("player.say.ready", { step: sentence(step.text) });
export const answerLine = (answer: string): string => sentence(answer);
