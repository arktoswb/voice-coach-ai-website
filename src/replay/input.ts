// What the replay tool is given: a session's records and the data they need that the events do
// not show, as it is now. Replay calls no service, so this is all it shows. Whoever
// passes the input, such as the analytics dashboard, asks dataNeeded what to send.
//
// The input is a JSON object { records, data }, or a bare list of records with no data.
// data.users maps a user id to that user's settings now: { theme, voice_id }. A screen
// that shows more user data adds its kind here, with its need in dataNeeded.

import { z } from "zod";
import { parseRecords, recordTime, type EventRecord } from "./records";
import { usersNeedingSettings, type SettingsByUser } from "./settings";

const DataSchema = z.object({
  users: z.record(z.string(), z.object({ theme: z.string().optional(), voice_id: z.string().optional() })).optional(),
});

export interface ReplayData {
  users?: SettingsByUser;
}

export interface ReplayInput {
  records: EventRecord[];
  data: ReplayData;
}

/** The data a replay can use for these records: by kind, the ids it needs. */
export interface DataNeeds {
  users: string[];
}

export function parseReplayInput(json: unknown): ReplayInput {
  const records = parseRecords(json);
  // The timeline leaves out records with no readable time; with none left, nothing plays.
  if (records.every((record) => Number.isNaN(recordTime(record))))
    throw new Error("no event records with a readable time");
  const rawData = Array.isArray(json) ? undefined : (json as { data?: unknown }).data;
  const parsed = DataSchema.safeParse(rawData ?? {});
  if (!parsed.success) throw new Error(`data: ${z.prettifyError(parsed.error)}`);
  return { records, data: parsed.data };
}

/** What the records need passed in: what their own events do not show. */
export function dataNeeded(records: EventRecord[]): DataNeeds {
  return { users: usersNeedingSettings(records) };
}

/** What the records need that the data does not hold. */
export function dataMissing(input: ReplayInput): DataNeeds {
  const needs = dataNeeded(input.records);
  return { users: needs.users.filter((id) => !input.data.users?.[id]) };
}
