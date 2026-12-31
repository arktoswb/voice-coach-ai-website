import { useEffect, useState } from "react";
import { useApp } from "../app/AppContext";
import { config } from "../core/config";

const { start_ms, type_ms, erase_ms, shown_ms, between_ms } = config["content/ai_requests.json"].suggestions;

/**
 * The placeholder that shows what the user can ask for: the suggestions, one after another,
 * each written and erased letter by letter. Null when there are none. It stands still while
 * it is not shown, and in a replay, which shows the first.
 */
export function useSuggestion(suggestions: string[], shown: boolean): string | null {
  const { mode } = useApp();
  const [written, setWritten] = useState("");
  // By their words: the same ones come as another list each time the artifact is read.
  const key = JSON.stringify(suggestions);
  const moves = mode === "live" && shown && suggestions.length > 0;

  useEffect(() => {
    if (!moves) return;
    const all = JSON.parse(key) as string[];
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    let timer: ReturnType<typeof setTimeout>;
    const later = (step: () => void, ms: number) => (timer = setTimeout(step, ms));
    const write = (index: number, length: number) => {
      const suggestion = all[index % all.length];
      const end = still ? suggestion.length : length;
      setWritten(suggestion.slice(0, end));
      if (end < suggestion.length) later(() => write(index, end + 1), type_ms);
      else later(() => (still ? write(index + 1, 0) : erase(index, end - 1)), shown_ms);
    };
    const erase = (index: number, length: number) => {
      setWritten(all[index % all.length].slice(0, length));
      if (length > 0) later(() => erase(index, length - 1), erase_ms);
      else later(() => write(index + 1, 1), between_ms);
    };
    later(() => write(0, 1), still ? 0 : start_ms);
    return () => {
      clearTimeout(timer);
      setWritten("");
    };
  }, [moves, key]);

  if (suggestions.length === 0) return null;
  return mode === "replay" ? suggestions[0] : written;
}
