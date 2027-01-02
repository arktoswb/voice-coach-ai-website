// What the replay tool is given: a session's records and the data they need that the events do
// not show, as it is now. Replay calls no service, so this is all it shows. Whoever
// passes the input, such as the analytics dashboard, asks dataNeeded what to send.
//
// The input is a JSON object { records, data }, or a bare list of records with no data.
// The kinds of data, in the service's shapes, are in src/data/shapes.ts and
// integration_docs/REPLAY.md. A screen that shows a new kind adds it there, with its
// need in dataNeeded.

import { z } from "zod";
import { config } from "../core/config";
import { CONTENT_KINDS, PassedDataSchema, USER_KINDS, type DataKind, type PassedData } from "../data/shapes";
import { parseRecords, recordTime, type EventRecord } from "./records";
import { userIdOf, usersNeedingSettings } from "./settings";

export interface ReplayInput {
  records: EventRecord[];
  data: PassedData;
}

/** The data a replay can use for these records: by kind, the ids or names it needs. */
export interface DataNeeds {
  /** Users whose settings the events do not show. */
  users: string[];
  /** Users whose artifacts, or Session Log, a screen shows. */
  artifacts: string[];
  session_log: string[];
  /** Images and videos of steps the player showed. An artifact's page also shows those its steps name. */
  media: string[];
  /** Names of the data that is the same for every user. */
  content: string[];
}

export function parseReplayInput(json: unknown): ReplayInput {
  const records = parseRecords(json);
  // The timeline leaves out records with no readable time; with none left, nothing plays.
  if (records.every((record) => Number.isNaN(recordTime(record))))
    throw new Error("no event records with a readable time");
  const rawData = Array.isArray(json) ? undefined : (json as { data?: unknown }).data;
  const parsed = PassedDataSchema.safeParse(rawData ?? {});
  if (!parsed.success) throw new Error(`data: ${z.prettifyError(parsed.error)}`);
  return { records, data: parsed.data };
}

type Shown = NonNullable<EventRecord["state_after"]>;

/** Whether a recorded screen shows a kind of data. */
const SHOWS: Record<DataKind, (state: Shown) => boolean> = {
  login_users: (state) => state.screen === "login",
  // The examples show on an empty list, and under a create box that sent nothing yet. A list with no count recorded may be empty in the data passed in.
  example_prompts: (state) =>
    (state.screen === "artifact_list" && !state.artifact_count) || (state.screen === "create" && !state.task_id),
  voices: (state) => state.screen === "settings",
  // A list recorded as empty needs nothing.
  // The player records its step. A session from before it did needs the artifact.
  artifacts: (state) =>
    state.screen === "artifact" ||
    (state.screen === "player" && state.step_text === undefined) ||
    (state.screen === "artifact_list" && state.artifact_count !== 0),
  session_log: (state) => state.screen === "session_log" && state.session_count !== 0,
};

/** What the records need passed in: what their own events do not show. */
export function dataNeeded(records: EventRecord[]): DataNeeds {
  const showing = (kind: DataKind) =>
    records.filter((record) => [record.state_before, record.state_after].some((state) => state && SHOWS[kind](state)));
  const usersShown = (kind: DataKind) => [
    ...new Set(
      showing(kind)
        .map(userIdOf)
        .filter((id): id is string => id !== null),
    ),
  ];
  // The settings panel, next to every screen of an app this wide, lists the voices to a logged-in user.
  const { settings_panel_min_width } = config["system/shell.json"];
  const hasPanel = records.some(
    (record) => userIdOf(record) !== null && Number(record.client_system?.screen_width) >= settings_panel_min_width,
  );
  const played = records
    .flatMap((record) => [record.state_before, record.state_after])
    .map((state) => (state?.screen === "player" ? state.step_media_id : undefined))
    .filter((id): id is string => typeof id === "string");
  return {
    users: usersNeedingSettings(records),
    artifacts: usersShown("artifacts"),
    session_log: usersShown("session_log"),
    media: [...new Set(played)],
    content: CONTENT_KINDS.filter((kind) => showing(kind).length > 0 || (kind === "voices" && hasPanel)),
  };
}

/** The images on the steps of the artifacts a session's screens open, among those passed in. */
function mediaOnPages(records: EventRecord[], artifacts: PassedData["artifacts"]): string[] {
  const opened = new Set(
    records
      .flatMap((record) => [record.state_before, record.state_after])
      .filter((state) => state && SHOWS.artifacts(state) && state.artifact_id !== undefined)
      .map((state) => String(state!.artifact_id)),
  );
  return Object.values(artifacts ?? {})
    .flat()
    .filter(({ id }) => opened.has(String(id)))
    .flatMap(({ document }) => document.steps.flatMap(({ media }) => (media ? [media.id] : [])));
}

/** What the records need that the data does not hold. */
export function dataMissing({ records, data }: ReplayInput): DataNeeds {
  const needs = dataNeeded(records);
  const missing: DataNeeds = { ...needs };
  for (const kind of ["users", ...USER_KINDS] as const)
    missing[kind] = needs[kind].filter((id) => !Object.hasOwn(data[kind] ?? {}, id));
  missing.media = [...new Set([...needs.media, ...mediaOnPages(records, data.artifacts)])].filter(
    (id) => !Object.hasOwn(data.media ?? {}, id),
  );
  missing.content = needs.content.filter((name) => !Object.hasOwn(data.content ?? {}, name));
  return missing;
}
