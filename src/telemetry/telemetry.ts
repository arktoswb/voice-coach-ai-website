// Sends the website's events to POST /telemetry/events, in batches, as
// configs/telemetry/sending.json says. Each event is checked against the website's own
// catalog first: one that fails is a bug, logged as an error and not sent.

import { ApiError, type Api } from "../core/api";
import { clientSystem as browserClientSystem, type ClientSystem } from "../core/clientSystem";
import { config } from "../core/config";
import { uuid } from "../core/ids";
import { localIsoWithOffset } from "../core/time";
import { checkEvent, type ClientEvent, type Flat, type ScreenState } from "./check";

export interface TrackInput {
  stateBefore?: ScreenState;
  stateAfter?: ScreenState;
  data?: Flat;
}

export interface Telemetry {
  track(event: string, input?: TrackInput): void;
  setUserId(userId: string | null): void;
  /** Drops the events of a deleted user that were not sent, also those of a send that fails later. */
  forgetUser(userId: string): void;
  /** Sends what is queued now, one request at a time. */
  flush(): Promise<void>;
  /**
   * Sends all queued events at once with keepalive, without waiting on any answer, for
   * a page being hidden or closed. Stops at the browser's keepalive limit.
   */
  sendOnHide(): void;
  /** Starts the timer and the sends when the page is hidden. Returns the stop function. */
  start(): () => void;
}

interface Pending {
  event: ClientEvent;
  attempts: number;
}

interface TelemetryResponse {
  accepted: string[];
  rejected: { index: number; event_id: string | null; errors: string[] }[];
}

export interface TelemetryOptions {
  api: Api;
  sessionId: string;
  clientSystem?: () => ClientSystem;
  now?: () => Date;
  log?: Pick<Console, "error" | "warn">;
}

export function createTelemetry(options: TelemetryOptions): Telemetry {
  const sending = config["telemetry/sending.json"];
  const catalog = config["telemetry/events.json"];
  const format = config["telemetry/format.json"];
  const batchSize = Math.min(sending.batch_size, format.max_events_per_request);
  const log = options.log ?? console;
  const system = options.clientSystem ?? browserClientSystem;

  let userId: string | null = null;
  let queue: Pending[] = [];
  const forgotten = new Set<string>();
  const isKept = ({ event }: Pending) => event.user_id == null || !forgotten.has(event.user_id);
  // One drain at a time, shared by every flush that comes while it runs, so batches go
  // one request after another, in queue order, and a failed one waits for the timer.
  let draining: Promise<void> | null = null;
  // Bytes of keepalive bodies not yet answered: the browser's limit counts them all.
  let keepaliveBytes = 0;
  const encoder = new TextEncoder();
  const bodyOf = (batch: Pending[]) => ({ events: batch.map((p) => p.event) });
  const bytesOf = (batch: Pending[]) => encoder.encode(JSON.stringify(bodyOf(batch))).length;

  function track(name: string, input: TrackInput = {}): void {
    const event: ClientEvent = {
      event_id: uuid(),
      event: name,
      client_system: system(),
      time_user: localIsoWithOffset(options.now?.() ?? new Date()),
      session_id: options.sessionId,
      user_id: userId,
    };
    if (input.stateBefore) event.state_before = input.stateBefore;
    if (input.stateAfter) event.state_after = input.stateAfter;
    if (input.data && Object.keys(input.data).length > 0) event.event_data = input.data;

    const errors = checkEvent(event, catalog, format);
    if (errors.length > 0) {
      // ERROR on purpose: a website event that does not match its own catalog is a bug.
      log.error(`telemetry: ${name} does not match configs/telemetry/events.json: ${errors.join("; ")}`);
      return;
    }
    queue.push({ event, attempts: 0 });
    if (queue.length > sending.max_queue) queue = queue.slice(queue.length - sending.max_queue);
    if (queue.length >= batchSize) void flush();
  }

  async function sendBatch(batch: Pending[], keepalive: boolean): Promise<void> {
    try {
      const answer = await options.api.json<TelemetryResponse>("/telemetry/events", {
        method: "POST",
        body: bodyOf(batch),
        keepalive,
      });
      logRejected(answer, batch);
    } catch (error) {
      if (error instanceof ApiError && error.status === 422 && isTelemetryResponse(error.body)) {
        logRejected(error.body, batch);
        return;
      }
      // The request failed: put the batch back, with the same event ids, so a resend
      // that the service already stored is dropped there as a duplicate.
      const kept = batch.filter(isKept);
      const retry = kept
        .map((p) => ({ ...p, attempts: p.attempts + 1 }))
        .filter((p) => p.attempts < sending.max_attempts);
      if (retry.length < kept.length)
        log.error(`telemetry: dropped ${kept.length - retry.length} events after ${sending.max_attempts} failed sends`);
      queue = [...retry, ...queue].slice(-sending.max_queue);
      throw error;
    }
  }

  function logRejected(answer: TelemetryResponse, batch: Pending[]): void {
    for (const rejected of answer.rejected ?? []) {
      const name = batch[rejected.index]?.event.event ?? "unknown";
      // ERROR on purpose: a rejected event is a bug in the website or its catalog.
      log.error(`telemetry: service rejected ${name} (${rejected.event_id}): ${rejected.errors.join("; ")}`);
    }
  }

  async function drain(): Promise<void> {
    while (queue.length > 0) {
      const batch = queue.slice(0, batchSize);
      queue = queue.slice(batch.length);
      try {
        await sendBatch(batch, false);
      } catch {
        return; // the timer tries again
      }
    }
  }

  function flush(): Promise<void> {
    draining ??= drain().finally(() => {
      draining = null;
    });
    return draining;
  }

  function sendOnHide(): void {
    // A closing page runs no more code once it is gone, so every batch starts now, in
    // parallel; the service orders events by their times. A failed one is queued again,
    // for a page that was only hidden.
    let batch: Pending[] = [];
    const send = () => {
      const bytes = bytesOf(batch);
      keepaliveBytes += bytes;
      void sendBatch(batch, true)
        .catch(() => undefined)
        .finally(() => {
          keepaliveBytes -= bytes;
        });
      batch = [];
    };
    while (queue.length > 0) {
      const next = [...batch, queue[0]];
      if (next.length <= batchSize && keepaliveBytes + bytesOf(next) <= sending.keepalive_max_bytes) {
        batch = next;
        queue = queue.slice(1);
      } else if (batch.length > 0) send();
      else break; // the next event does not fit: it waits in the queue
    }
    if (batch.length > 0) send();
  }

  function start(): () => void {
    const timer = setInterval(() => void flush(), sending.flush_interval_ms);
    const onHide = () => {
      if (document.visibilityState === "hidden") sendOnHide();
    };
    const onPageHide = () => sendOnHide();
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onPageHide);
    };
  }

  return {
    track,
    setUserId: (id) => {
      userId = id;
    },
    forgetUser: (id) => {
      forgotten.add(id);
      queue = queue.filter(isKept);
    },
    flush,
    sendOnHide,
    start,
  };
}

function isTelemetryResponse(body: unknown): body is TelemetryResponse {
  return (
    !!body && typeof body === "object" && "rejected" in body && Array.isArray((body as TelemetryResponse).rejected)
  );
}

/** The Telemetry of replay mode: a replayed session emits nothing. */
export const replayTelemetry: Telemetry = {
  track: () => undefined,
  setUserId: () => undefined,
  forgetUser: () => undefined,
  flush: () => Promise.resolve(),
  sendOnHide: () => undefined,
  start: () => () => undefined,
};
