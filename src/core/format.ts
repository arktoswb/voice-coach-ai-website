// Amounts and times as the user reads them. The words are in configs/content/text.json.

import type { ArtifactStep } from "../data/shapes";
import { text } from "./text";

const counted = (key: string, count: number) => text(`amounts.${key}_${count === 1 ? "one" : "many"}`, { count });

export const stepCount = (count: number): string => counted("steps", count);

/** 630 seconds as 10 min 30 s. */
export function duration(seconds: number): string {
  const total = Math.round(seconds);
  const parts = [
    ["hours", Math.floor(total / 3600)],
    ["minutes", Math.floor(total / 60) % 60],
    ["seconds", total % 60],
  ] as const;
  const shown = parts.filter(([, count]) => count > 0);
  return (shown.length > 0 ? shown : [parts[2]]).map(([unit, count]) => text(`amounts.${unit}`, { count })).join(" ");
}

/** How long or how many times a step is done, or null for one that is only its text. */
export function stepAmount(step: ArtifactStep): string | null {
  if (step.seconds !== undefined) return duration(step.seconds);
  return step.reps !== undefined ? counted("reps", step.reps) : null;
}

/** A time in the browser's language and time zone. */
export function dateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date);
}

/** 630 seconds as 10:30, as a clock shows them. */
export function clock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const two = (part: number) => String(part).padStart(2, "0");
  const [hours, minutes] = [Math.floor(total / 3600), Math.floor(total / 60) % 60];
  return hours > 0 ? `${hours}:${two(minutes)}:${two(total % 60)}` : `${minutes}:${two(total % 60)}`;
}
