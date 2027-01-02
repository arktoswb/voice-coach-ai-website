// The replay side of the data layer: what was passed in with the session, for the user
// the session shows at this moment, with what the events show laid over it. It calls
// nothing, and what was not passed is missing.

import type { AppState } from "../app/state";
import { baseScreen } from "../app/state";
import type { DataLayer, Loaded } from "./data";
import { artifactById, artifactFields, type Artifact, type DataKind, type DataKinds, type PassedData } from "./shapes";

type AllLoaded = { [K in DataKind]: Loaded<DataKinds[K]> };

const given = <T>(value: T | undefined): Loaded<T> =>
  value === undefined ? { status: "missing" } : { status: "ready", value };

/** Own keys only: ids come from records, and one can be named as an object property. */
const ofId = <T>(byId: Record<string, T> | undefined, id: string | null): T | undefined =>
  byId && id !== null && Object.hasOwn(byId, id) ? byId[id] : undefined;

/**
 * A list as passed in, under the count its screen recorded: none recorded is an empty
 * list, whatever was added since, and some recorded is never shown as an empty list.
 */
function counted<T>(list: T[] | undefined, count: unknown): Loaded<T[]> {
  if (count === 0) return { status: "ready", value: [] };
  if (typeof count === "number" && list?.length === 0) return { status: "missing" };
  return given(list);
}

/**
 * The artifacts with the AI access the events tell, the open one also with the title and
 * settings its screen recorded, and the rest as passed in.
 */
function withRecorded(passed: Artifact[], state: AppState): Artifact[] {
  const artifacts = passed.map((artifact) => {
    const ai_can_read = state.aiAccess.get(String(artifact.id));
    return ai_can_read === undefined ? artifact : { ...artifact, document: { ...artifact.document, ai_can_read } };
  });
  const screen = baseScreen(state);
  if (screen.screen !== "artifact") return artifacts;
  const open = artifactById(artifacts, screen.artifact_id);
  if (!open) return artifacts;
  const {
    artifact_title: title,
    ai_can_read,
    shuffle,
    random,
    repeat,
  } = { ...artifactFields(open), ...screen } as ReturnType<typeof artifactFields>;
  const document = {
    ...open.document,
    title,
    ai_can_read,
    playlist: { ...open.document.playlist, shuffle, random, repeat },
  };
  return artifacts.map((artifact) => (artifact === open ? { ...open, document } : artifact));
}

export function replayData(passed: PassedData, state: AppState): DataLayer {
  const screen = baseScreen(state);
  const artifacts = ofId(passed.artifacts, state.userId);
  const all: AllLoaded = {
    login_users: given(passed.content?.login_users),
    example_prompts: given(passed.content?.example_prompts),
    voices: given(passed.content?.voices),
    artifacts: counted(artifacts && withRecorded(artifacts, state), screen.artifact_count),
    session_log: counted(ofId(passed.session_log, state.userId), screen.session_count),
  };
  return {
    get: <K extends DataKind>(kind: K) => all[kind] as Loaded<DataKinds[K]>,
    load: () => Promise.resolve(),
    subscribe: () => () => undefined,
    media: ({ id }) => {
      const url = ofId(passed.media, id);
      return url === undefined ? null : { url, still: null };
    },
  };
}
