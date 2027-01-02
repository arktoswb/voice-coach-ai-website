// /replay: plays one session's events like a video. The frame in the middle is the
// app itself in replay mode, at the size of the device the session ran on, its state
// rebuilt from the events up to the playback position; the list beside it is the
// events, the current one marked. The page calls no service: the session and the data
// it needs are passed in, by a file or by the analytics dashboard (messages.ts).

import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ReactNode,
} from "react";
import { replayActions, AppContext, type AppContextValue } from "../../src/app/AppContext";
import { AppView } from "../../src/app/AppView";
import { initialState, type AppState } from "../../src/app/state";
import { replayApi } from "../../src/core/api";
import { config } from "../../src/core/config";
import { text } from "../../src/core/text";
import { NextIcon, PreviousIcon } from "../../src/shell/icons";
import { replayTelemetry } from "../../src/telemetry/telemetry";
import { themeById } from "../../src/theme/themes";
import { replayData } from "../../src/data/replay";
import type { PassedData } from "../../src/data/shapes";
import { startOf, statesOf } from "../../src/replay/fold";
import { dataMissing, parseReplayInput, type DataNeeds, type ReplayInput } from "../../src/replay/input";
import { useReplayMessages } from "./messages";
import { buildTimeline, indexAt, type EventRecord, type Timeline } from "../../src/replay/records";
import { settingsForSession, type SettingsByUser } from "../../src/replay/settings";
import { useReplayClock } from "./useReplayClock";

const settings = config["web_tools/replay.json"];
const START = initialState(themeById(null).id);

function clock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

export function ReplayPage() {
  const [input, setInput] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fail = (reason: string) => setError(text("replay.load_failed", { reason }));

  const load = (given: ReplayInput) => {
    const timeline = buildTimeline(given.records, settings.max_gap_ms);
    setInput({
      timeline,
      userSettings: settingsForSession(timeline.records, given.data.users),
      data: given.data,
      missing: dataMissing(given),
    });
    setError(null);
  };
  useReplayMessages(load, fail);

  const openFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      load(parseReplayInput(JSON.parse(await file.text())));
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e));
    }
  };

  const missing = input ? missingNames(input.missing) : [];
  return (
    <div className="replay">
      <header className="replay-bar">
        <a className="tools-back" href="../">
          {text("web_tools.back")}
        </a>
        <h1 className="replay-title">{text("replay.title")}</h1>
        {input && <SessionInfo record={input.timeline.records[0]} />}
        <label className="replay-open">
          {text("replay.open_file")}
          <input type="file" accept="application/json,.json" onChange={(e) => void openFile(e)} />
        </label>
      </header>
      {error && <p className="replay-error">{error}</p>}
      {missing.length > 0 && (
        <p className="replay-missing">
          {text("replay.missing_data", {
            missing: missing.join(", "),
          })}
        </p>
      )}
      {input ? (
        <Player
          key={input.timeline.times.join()}
          timeline={input.timeline}
          userSettings={input.userSettings}
          data={input.data}
        />
      ) : (
        !error && <p className="replay-empty">{text("replay.empty")}</p>
      )}
    </div>
  );
}

interface Loaded {
  timeline: Timeline;
  userSettings: SettingsByUser;
  data: PassedData;
  missing: DataNeeds;
}

/** What the input lacks, each in words. */
function missingNames(missing: DataNeeds): string[] {
  const ofUsers = (key: string, ids: string[]) => ids.map((id) => text(`replay.${key}`, { user_id: id }));
  return [
    ...ofUsers("missing_user", missing.users),
    ...ofUsers("missing_artifacts", missing.artifacts),
    ...ofUsers("missing_session_log", missing.session_log),
    ...(missing.media.length > 0 ? [text("replay.missing_media", { count: missing.media.length })] : []),
    ...missing.content.map((name) => text(`replay.content_names.${name}`)),
  ];
}

function SessionInfo({ record }: { record: EventRecord | undefined }) {
  if (!record) return null;
  const system = record.client_system ?? {};
  const parts = [
    record.session_id,
    record.client_version && `v${record.client_version}`,
    [system.device_type, system.os, system.browser].filter(Boolean).join(" "),
  ].filter(Boolean);
  return <span className="replay-session">{parts.join(" · ")}</span>;
}

type DeviceType = keyof (typeof settings)["frames"];

interface Frame {
  deviceType: DeviceType;
  width: number;
  height: number;
}

const size = (value: unknown) => (typeof value === "number" && value > 0 ? value : null);

/** The size the app drew in, as a client_system records it, else null. */
function recordedSize(system: Record<string, unknown>): { width: number; height: number } | null {
  const width = size(system.screen_width);
  const height = size(system.screen_height);
  return width && height ? { width, height } : null;
}

/**
 * The size the app had at each event: the size its client_system records, carried
 * forward to events that record none, such as server events without the header, and
 * back to those before the first. A session that records no size plays in the frame
 * of its device type, desktop when unknown.
 */
function framesOf(timeline: Timeline): { start: Frame; at: Frame[] } {
  const systems = timeline.records.map((r) => r.client_system ?? {});
  const typed = systems.map((s) => s.device_type).find((t) => typeof t === "string" && t in settings.frames);
  const deviceType = (typed ?? "desktop") as DeviceType;
  const sizes = systems.map(recordedSize);
  let last = sizes.find((s) => s !== null) ?? settings.frames[deviceType];
  const start = { deviceType, ...last };
  const at = sizes.map((s) => {
    last = s ?? last;
    return { deviceType, ...last };
  });
  return { start, at };
}

/**
 * The app at the size it had, scaled down to the room it has, so the layout is the one
 * the user saw: desktop for a desktop session, narrow for a phone or a narrow window.
 */
function DeviceFrame({ frame, children }: { frame: Frame; children: ReactNode }) {
  const roomRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const room = roomRef.current;
    if (!room) return;
    const fit = () => {
      const { width, height } = room.getBoundingClientRect();
      if (width > 0 && height > 0) setScale(Math.min(1, width / frame.width, height / frame.height));
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(room);
    return () => observer.disconnect();
  }, [frame.width, frame.height]);
  return (
    <div ref={roomRef} className="replay-room">
      <div
        className={`replay-device replay-device--${frame.deviceType}`}
        style={{ width: frame.width * scale, height: frame.height * scale }}
      >
        <div
          className="replay-device-screen"
          style={{ width: frame.width, height: frame.height, transform: `scale(${scale})` }}
        >
          {children}
        </div>
      </div>
    </div>
  );
}

function Player({
  timeline,
  userSettings,
  data: passed,
}: {
  timeline: Timeline;
  userSettings: SettingsByUser;
  data: PassedData;
}) {
  const [speed, setSpeed] = useState(settings.default_speed);
  const { position, playing, seek, toggle, pause } = useReplayClock(timeline.duration, speed);
  const start = useMemo(() => startOf(timeline.records, START, userSettings), [timeline, userSettings]);
  const states = useMemo(() => statesOf(timeline.records, START, userSettings), [timeline, userSettings]);
  const frames = useMemo(() => framesOf(timeline), [timeline]);
  const index = indexAt(timeline, position);

  // A toast shows for as long as it did live, then the state goes on without it.
  const recorded = index >= 0 ? states[index] : start;
  const data = useMemo(() => replayData(passed, recorded), [passed, recorded]);
  let state: AppState = recorded;
  const toast = state.toast;
  if (toast && position - timeline.positions[toast.id] > config["system/shell.json"].error_toast_ms)
    state = { ...state, toast: null };

  const value: AppContextValue = {
    mode: "replay",
    state,
    actions: replayActions,
    data,
    api: replayApi,
    telemetry: replayTelemetry,
  };

  // The same function from frame to frame, so the event list does not render with the clock.
  const jump = useCallback(
    (to: number) => {
      const target = Math.max(0, Math.min(timeline.records.length - 1, to));
      seek(timeline.positions[target]);
    },
    [timeline, seek],
  );

  // Space plays and pauses; the arrows step from event to event.
  const keys = useRef({ toggle, jump, index });
  useLayoutEffect(() => {
    keys.current = { toggle, jump, index };
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
      const k = keys.current;
      if (event.key === " ") k.toggle();
      else if (event.key === "ArrowRight") k.jump(k.index + 1);
      else if (event.key === "ArrowLeft") k.jump(k.index - 1);
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="replay-main">
      <section className="replay-stage">
        <DeviceFrame frame={index >= 0 ? frames.at[index] : frames.start}>
          <AppContext.Provider value={value}>
            <AppView />
          </AppContext.Provider>
        </DeviceFrame>
        <div className="replay-controls">
          <button
            type="button"
            className="replay-btn"
            onClick={() => jump(index - 1)}
            aria-label={text("replay.previous_event")}
          >
            <PreviousIcon />
          </button>
          <button type="button" className="replay-btn replay-btn--play" onClick={toggle}>
            {playing ? text("replay.pause") : text("replay.play")}
          </button>
          <button
            type="button"
            className="replay-btn"
            onClick={() => jump(index + 1)}
            aria-label={text("replay.next_event")}
          >
            <NextIcon />
          </button>
          <input
            className="replay-scrub"
            type="range"
            min={0}
            max={timeline.duration}
            step={1}
            value={position}
            onChange={(e) => {
              pause();
              seek(Number(e.target.value));
            }}
          />
          <span className="replay-time">
            {clock(position)} / {clock(timeline.duration)}
          </span>
          <select
            className="replay-speed"
            aria-label={text("replay.speed")}
            value={speed}
            onChange={(e) => setSpeed(Number(e.target.value))}
          >
            {settings.speeds.map((s) => (
              <option key={s} value={s}>
                {s}x
              </option>
            ))}
          </select>
        </div>
        <p className="replay-note">{text("replay.not_replayed")}</p>
      </section>
      <EventList timeline={timeline} current={index} onPick={jump} />
    </div>
  );
}

/** The session's events. Memoized: the clock moves every frame, the current event rarely. */
const EventList = memo(function EventList({
  timeline,
  current,
  onPick,
}: {
  timeline: Timeline;
  current: number;
  onPick: (index: number) => void;
}) {
  const currentRef = useRef<HTMLLIElement>(null);
  useEffect(() => {
    currentRef.current?.scrollIntoView({ block: "nearest" });
  }, [current]);
  const start = timeline.times[0] ?? 0;
  return (
    <aside className="replay-events">
      <h2 className="replay-events-title">
        {text("replay.events")} ({timeline.records.length})
      </h2>
      <ol className="replay-event-list">
        {timeline.records.map((record, i) => {
          const before = record.state_before?.screen?.toString();
          const after = record.state_after?.screen?.toString();
          const data = Object.entries(record.event_data ?? {});
          return (
            <li key={record.event_id} ref={i === current ? currentRef : undefined}>
              <button
                type="button"
                className={`replay-event${i === current ? " replay-event--current" : ""}${i > current ? " replay-event--future" : ""}`}
                onClick={() => onPick(i)}
              >
                <span className="replay-event-time">+{clock(timeline.times[i] - start)}</span>
                <span
                  className={`replay-event-name replay-event-name--${record.emitter === "server" ? "server" : "client"}`}
                >
                  {record.event}
                </span>
                {(before || after) && (
                  <span className="replay-event-screens">
                    {before && after && before !== after
                      ? text("replay.screen_change", { before, after })
                      : (after ?? before)}
                  </span>
                )}
                {data.length > 0 && (
                  <span className="replay-event-data">
                    {data.map(([key, value]) => `${key}: ${String(value)}`).join(", ")}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ol>
    </aside>
  );
});
