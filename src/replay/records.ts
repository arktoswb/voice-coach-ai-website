// A session's stored event records, as TELEMETRY.md in the service repo shows them:
// client and server events together, the server's taking session_id and time_user
// from the headers the website sends on every call. Parsed leniently: a record from
// another version still plays, and fields replay does not use are kept as they are.

import { z } from "zod";

const flat = z.record(z.string(), z.union([z.string(), z.number(), z.boolean()]));

const RecordSchema = z.looseObject({
  event_id: z.string(),
  event: z.string(),
  emitter: z.string(),
  time_server: z.string(),
  time_user: z.string().nullish(),
  user_id: z.union([z.string(), z.number()]).nullish(),
  session_id: z.string().nullish(),
  client_system: z.record(z.string(), z.unknown()).nullish(),
  client_version: z.string().nullish(),
  api_version: z.string().nullish(),
  state_before: flat.nullish(),
  state_after: flat.nullish(),
  event_data: flat.nullish(),
});

export type EventRecord = z.infer<typeof RecordSchema>;

/** Records from a JSON list, or from an object that holds the list as events or records. */
export function parseRecords(json: unknown): EventRecord[] {
  const list = Array.isArray(json)
    ? json
    : json && typeof json === "object"
      ? ((json as { events?: unknown }).events ?? (json as { records?: unknown }).records)
      : undefined;
  if (!Array.isArray(list)) throw new Error("expected a list of event records");
  return list.map((item, index) => {
    const parsed = RecordSchema.safeParse(item);
    if (!parsed.success) throw new Error(`record ${index}: ${z.prettifyError(parsed.error)}`);
    return parsed.data;
  });
}

/** When the event happened: the user's clock, which client and server events share, else the server's. */
export function recordTime(record: EventRecord): number {
  const user = record.time_user ? Date.parse(record.time_user) : NaN;
  return Number.isNaN(user) ? Date.parse(record.time_server) : user;
}

export interface Timeline {
  records: EventRecord[];
  /** Each record's real time, in ms since the epoch. */
  times: number[];
  /**
   * Each record's place in the replay, in ms from the start, with long gaps shortened.
   * Each place is after the one before, also for records at the same time, so every
   * record can be picked and stepped to; times keep the real times.
   */
  positions: number[];
  duration: number;
}

export function buildTimeline(records: EventRecord[], maxGapMs: number): Timeline {
  const sorted = records
    .map((record, index) => ({ record, index, time: recordTime(record) }))
    .filter((item) => !Number.isNaN(item.time))
    .sort((a, b) => a.time - b.time || a.index - b.index);
  const positions: number[] = [];
  let position = 0;
  sorted.forEach((item, i) => {
    // At least 1 ms, the scrubber's step, apart: records at the same time play in order.
    if (i > 0) position += Math.max(1, Math.min(item.time - sorted[i - 1].time, maxGapMs));
    positions.push(position);
  });
  return { records: sorted.map((s) => s.record), times: sorted.map((s) => s.time), positions, duration: position };
}

/** The index of the last record at or before a position, or -1 before the first. */
export function indexAt(timeline: Timeline, position: number): number {
  let low = 0;
  let high = timeline.positions.length - 1;
  let found = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (timeline.positions[mid] <= position) {
      found = mid;
      low = mid + 1;
    } else high = mid - 1;
  }
  return found;
}
