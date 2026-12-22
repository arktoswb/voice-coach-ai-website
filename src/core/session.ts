import { config } from "./config";
import { uuid } from "./ids";

// One visit, for telemetry: made when the tab first opens the site and kept in
// sessionStorage, so a refresh keeps it and a new tab starts another. Not the login.
export function telemetrySessionId(storage?: Storage): string {
  const key = config["telemetry/sending.json"].session_storage_key;
  try {
    // Inside the try: when site data is blocked, reading sessionStorage itself throws.
    const kept = storage ?? globalThis.sessionStorage;
    const existing = kept?.getItem(key);
    if (existing) return existing;
    const id = `s_${uuid()}`;
    kept?.setItem(key, id);
    return id;
  } catch {
    // Storage can be blocked (private modes, embedded frames): the id then lasts until refresh.
    return `s_${uuid()}`;
  }
}
