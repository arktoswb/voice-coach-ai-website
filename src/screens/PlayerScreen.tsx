import type { ReactNode } from "react";
import { useApp } from "../app/AppContext";
import type { PlayerView, ScreenState } from "../app/state";
import type { PlayerCommand } from "../core/config";
import { text } from "../core/text";
import { useData } from "../data/data";
import { artifactById } from "../data/shapes";
import { wordFor } from "../player/commands";
import { Button, IconButton } from "../shell/Button";
import { BackIcon, CheckIcon, MicrophoneIcon, NextIcon, PauseIcon, PlayIcon, RepeatIcon } from "../shell/icons";
import { PlaceholderScreen } from "./PlaceholderScreen";

const PLAYLIST = [
  ["shuffle", "player.shuffle"],
  ["random", "player.random"],
  ["repeat", "player.repeat_all"],
] as const;

/** The coach player, drawn from what its screen records, so a replay shows the step the user saw. */
export function PlayerScreen({ screen }: { screen: ScreenState }) {
  return screen.step_text === undefined ? <FromArtifact screen={screen} /> : <Player screen={screen} />;
}

/** A replay of a session that recorded only the step's index: its text is the artifact's now. */
function FromArtifact({ screen }: { screen: ScreenState }) {
  const artifacts = useData("artifacts");
  const artifact = artifacts.status === "ready" ? artifactById(artifacts.value, screen.artifact_id) : undefined;
  const step = artifact?.document.steps[Number(screen.step_index)];
  if (!artifact || !step) return <PlaceholderScreen screen={screen} message={text("replay.data_not_passed")} />;
  const shown: ScreenState = { artifact_title: artifact.document.title, step_text: step.text, ...screen };
  if (step.seconds !== undefined) shown.step_seconds = step.seconds;
  if (step.reps !== undefined) shown.step_reps = step.reps;
  return <Player screen={shown} />;
}

function Player({ screen }: { screen: ScreenState }) {
  const { state, actions } = useApp();
  const paused = screen.player_state === "paused";
  const phase = String(screen.phase ?? "step");
  const counted = screen.step_reps !== undefined;
  const right = phase === "answer" && screen.answer_right === true;
  const finish: PlayerCommand = counted && phase === "step" ? "done" : "next";
  return (
    <div className="screen-body player">
      <div className="screen-head">
        <IconButton label={text("player.leave")} onClick={() => actions.playerCommand("exit")}>
          <BackIcon />
        </IconButton>
        <h2 className="screen-title">{screen.artifact_title}</h2>
      </div>
      <div className="player-status">
        <span className={`player-phase${paused || (phase !== "step" && !right) ? " player-phase--quiet" : ""}`}>
          {text(
            paused ? "player.paused" : right ? "player.right" : phase === "step" ? "player.playing" : `player.${phase}`,
          )}
        </span>
        <span>
          {placeOf(screen)}
          {screen.answers_right !== undefined &&
            `, ${text("player.answers_right", { count: String(screen.answers_right) })}`}
        </span>
      </div>
      <Progress screen={screen} />

      <Dial screen={screen} />
      <p className="player-step">{screen.step_text}</p>
      {screen.step_answer !== undefined && <p className="player-answer">{screen.step_answer}</p>}
      <p className="player-next">
        {screen.next_step_text === undefined
          ? screen.step_number !== undefined && text("player.last_step")
          : text("player.next_up", { step: String(screen.next_step_text) })}
      </p>

      <div className="player-controls">
        <Control label={text("player.repeat")} onClick={() => actions.playerCommand("repeat")}>
          <RepeatIcon />
        </Control>
        <Control
          label={text(paused ? "player.resume" : "player.pause")}
          main
          onClick={() => actions.playerCommand(paused ? "resume" : "pause")}
        >
          {paused ? <PlayIcon /> : <PauseIcon />}
        </Control>
        <Control label={text(`player.${finish}`)} onClick={() => actions.playerCommand(finish)}>
          {finish === "done" ? <CheckIcon /> : <NextIcon />}
        </Control>
      </div>

      <Voice view={state.player} paused={paused} finish={finish} asks={screen.step_has_answer === true} />

      <div className="player-playlist" role="group" aria-label={text("player.playlist")}>
        {PLAYLIST.map(([setting, label]) => (
          <button
            key={setting}
            type="button"
            className="player-toggle"
            aria-pressed={screen[setting] === true}
            onClick={() => actions.changePlaylist({ [setting]: screen[setting] !== true })}
          >
            {text(label)}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Steps drawn by chance without an end have no total. */
const isEndless = (screen: ScreenState) => screen.random === true && screen.repeat === true;

function placeOf(screen: ScreenState): string {
  const { step_number: step, round_length: total, round_number: round } = screen;
  if (step === undefined || total === undefined || round === undefined) return "";
  if (isEndless(screen)) return text("player.step", { step: Number(screen.steps_done ?? 0) + 1 });
  const place = text("player.step_of", { step: String(step), total: String(total) });
  return screen.repeat === true ? `${place}, ${text("player.round", { round: String(round) })}` : place;
}

function Progress({ screen }: { screen: ScreenState }) {
  const [step, total] = [Number(screen.step_number), Number(screen.round_length)];
  if (isEndless(screen) || !(total > 0)) return null;
  return (
    <div className="player-progress" aria-hidden="true">
      <div className="player-progress-done" style={{ width: `${(100 * step) / total}%` }} />
    </div>
  );
}

const RADIUS = 46;
const AROUND = 2 * Math.PI * RADIUS;

/** The number to look at: seconds left, times to do, or which step it is. The ring runs down with the seconds. */
function Dial({ screen }: { screen: ScreenState }) {
  const { step_seconds: whole, step_reps: reps } = screen;
  const left = screen.seconds_left ?? whole;
  const timed = whole !== undefined && screen.phase !== "answer";
  const [count, unit] = timed
    ? [Number(left), Number(left) === 1 ? "unit_second" : "unit_seconds"]
    : reps !== undefined
      ? [Number(reps), Number(reps) === 1 ? "unit_rep" : "unit_reps"]
      : [Number(screen.step_number ?? Number(screen.step_index) + 1), "unit_step"];
  const part = timed && screen.phase !== "ready" ? Math.min(1, Number(left) / Number(whole)) : 1;
  return (
    <div className="player-dial">
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle className="player-dial-track" cx="50" cy="50" r={RADIUS} />
        <circle
          className="player-dial-left"
          cx="50"
          cy="50"
          r={RADIUS}
          strokeDasharray={AROUND}
          strokeDashoffset={AROUND * (1 - part)}
        />
      </svg>
      <div className="player-dial-text">
        <span className="player-dial-number">{count}</span>
        <span className="player-dial-unit">{text(`player.${unit}`)}</span>
      </div>
    </div>
  );
}

function Control(props: { label: string; main?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <div className="player-control">
      <IconButton
        label={props.label}
        className={props.main ? "player-button player-button--main" : "player-button"}
        onClick={props.onClick}
      >
        {props.children}
      </IconButton>
      <span className="player-control-label" aria-hidden="true">
        {props.label}
      </span>
    </div>
  );
}

/** What does not work and a way to try again, whether the coach listens, and what was heard. */
function Voice(props: { view: PlayerView; paused: boolean; finish: PlayerCommand; asks: boolean }) {
  const { view, paused, finish, asks } = props;
  const { mode, actions } = useApp();
  const { microphone, heard, issues } = view;
  const canRetry = issues.some((issue) => issue !== "speech_recognition_unsupported" && issue !== "insecure_page");
  const words = (paused ? (["resume", "repeat"] as const) : (["pause", "repeat", finish] as const)).map(
    (command) => `"${wordFor(command)}"`,
  );
  const commands = `${words.slice(0, -1).join(", ")}${text("player.or")}${words.at(-1)}`;
  return (
    <>
      {mode === "live" && microphone !== "off" && (
        <p className={`player-microphone${microphone === "listening" ? " player-microphone--open" : ""}`}>
          <MicrophoneIcon />
          {text(`player.mic.${microphone}${microphone === "listening" && asks && !paused ? "_answer" : ""}`, {
            commands,
          })}
        </p>
      )}
      <p className={`player-heard${heard?.command ? " player-heard--command" : ""}`} aria-live="polite">
        {heard && text("player.heard", { text: heard.text })}
      </p>
      {issues.length > 0 && (
        <div className="card card--error player-issues" role="status">
          {issues.map((issue) => (
            <p key={issue} className="card-text">
              {text(`player.issues.${issue}`)}
            </p>
          ))}
          {canRetry && (
            <Button className="card-action" onClick={actions.retryPlayerVoice}>
              {text("player.try_again")}
            </Button>
          )}
        </div>
      )}
    </>
  );
}
