// The live side of the data layer: reads the service, and keeps what it read so a
// screen opens at once with it while it is read again.

import { ApiError, mediaUrl, type Api } from "../core/api";
import { config } from "../core/config";
import { text } from "../core/text";
import type { DataLayer, Loaded } from "./data";
import {
  USER_KINDS,
  type Artifact,
  type DataKind,
  type DataKinds,
  type ExamplePrompt,
  type LogEntry,
  type UserSummary,
  type VoiceCatalog,
} from "./shapes";

const READERS: { [K in DataKind]: (api: Api) => Promise<DataKinds[K]> } = {
  login_users: async (api) => (await api.json<{ users: UserSummary[] }>("/users")).users,
  example_prompts: async (api) => (await api.json<{ prompts: ExamplePrompt[] }>("/content/example-prompts")).prompts,
  voices: (api) => api.json<VoiceCatalog>("/content/voices"),
  artifacts: async (api) => (await api.json<{ artifacts: Artifact[] }>("/artifacts")).artifacts,
  session_log: async (api) => (await api.json<{ entries: LogEntry[] }>("/session-log")).entries,
};

export interface LiveData extends DataLayer {
  /** Changes what is known, as after a write. A read under way is made again, since its answer may be older. */
  update<K extends DataKind>(kind: K, change: (value: DataKinds[K]) => DataKinds[K]): void;
  /** Forgets one user's data, at login and logout. */
  forgetUser(): void;
}

/** What an error of the service means for the user. */
export function messageOf(error: unknown): string {
  if (!(error instanceof ApiError)) return text("errors.unknown");
  const service = config["system/service.json"];
  if (error.status === 0) return text("errors.unreachable", { url: service.base_url });
  if (error.code === "api_version_unknown") {
    const accepted = (error.body as { error?: { accepted_api_versions?: string[] } }).error?.accepted_api_versions;
    return text("errors.version_unknown", { version: service.api_version, accepted: (accepted ?? []).join(", ") });
  }
  return error.message;
}

export const codeOf = (error: unknown): string => (error instanceof ApiError ? error.code : "unknown");

interface Entry {
  loaded: Loaded<unknown>;
  /** Counts the changes made here, so an answer asked for before one is not taken. */
  version: number;
  reading: Promise<void> | null;
}

/**
 * onFailed hears of every failed read. kept says the screen still shows what was read
 * before, so the failure shows nowhere yet. withUnsaved puts the changes on their way to the
 * service over the artifacts it answers, which do not have them yet.
 */
export function createLiveData(
  api: Api,
  onFailed: (error: unknown, kept: boolean) => void,
  withUnsaved: (artifacts: Artifact[]) => Artifact[] = (artifacts) => artifacts,
): LiveData {
  const newEntry = (): Entry => ({ loaded: { status: "loading" }, version: 0, reading: null });
  const entries = new Map<DataKind, Entry>();
  const listeners = new Set<() => void>();

  function entryOf(kind: DataKind): Entry {
    let entry = entries.get(kind);
    if (!entry) entries.set(kind, (entry = newEntry()));
    return entry;
  }

  function set(entry: Entry, loaded: Loaded<unknown>): void {
    entry.loaded = loaded;
    for (const listener of [...listeners]) listener();
  }

  async function read(kind: DataKind, entry: Entry): Promise<void> {
    // An entry forgotten at logout is no longer in the map: its answer is another user's.
    const current = () => entries.get(kind) === entry;
    if (entry.loaded.status === "failed") set(entry, { status: "loading" });
    try {
      for (;;) {
        const version = entry.version;
        const read = await READERS[kind](api);
        if (!current()) return;
        if (version !== entry.version) continue;
        // Only for an answer that is taken: the caller also keeps what the service holds from it.
        const value = kind === "artifacts" ? withUnsaved(read as Artifact[]) : read;
        return set(entry, { status: "ready", value });
      }
    } catch (error) {
      if (!current()) return;
      const kept = entry.loaded.status === "ready";
      if (!kept) set(entry, { status: "failed", message: messageOf(error) });
      onFailed(error, kept);
    }
  }

  return {
    get: <K extends DataKind>(kind: K) => entryOf(kind).loaded as Loaded<DataKinds[K]>,
    load(kind) {
      const entry = entryOf(kind);
      entry.reading ??= read(kind, entry).finally(() => {
        entry.reading = null;
      });
      return entry.reading;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    media: ({ id }) => ({ url: mediaUrl(id), still: mediaUrl(id, true) }),
    update<K extends DataKind>(kind: K, change: (value: DataKinds[K]) => DataKinds[K]) {
      const entry = entryOf(kind);
      entry.version += 1;
      if (entry.loaded.status === "ready")
        set(entry, { status: "ready", value: change(entry.loaded.value as DataKinds[K]) });
    },
    forgetUser() {
      for (const kind of USER_KINDS) entries.delete(kind);
      for (const listener of [...listeners]) listener();
    },
  };
}
