import { useState, type ReactNode } from "react";
import { useApp } from "../app/AppContext";
import { EMPTY_REQUEST, isBusy, type PlayerView, type ScreenState, type StepDrawing } from "../app/state";
import { config, type PlayerCommand } from "../core/config";
import { clock, stepAmount } from "../core/format";
import { text } from "../core/text";
import { useData, type DataLayer } from "../data/data";
import { artifactById, type MediaKind, type StepMedia } from "../data/shapes";
import { findStep } from "../data/steps";
import { wordFor } from "../player/commands";
import { Button, IconButton } from "../shell/Button";
import { BackIcon, CheckGlyph, PauseGlyph, PlayGlyph, RepeatGlyph, SkipGlyph } from "../shell/icons";
import { FlowSteps, Footer } from "./CoachParts";
import { PlaceholderScreen } from "./PlaceholderScreen";
import { MEDIA_ICONS, MEDIA_KINDS, MediaBox, StepMediaView } from "./StepMedia";

const { timing } = config["content/player.json"];
/** Bars that move while the coach listens, so the user sees when to speak. */
const BARS = [0, 1, 2, 3, 4];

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
  if (step.media) Object.assign(shown, { step_media_id: step.media.id, step_media_kind: step.media.kind });
  return <Player screen={shown} />;
}

function Player({ screen }: { screen: ScreenState }) {
  const { state, actions, data } = useApp();
  const paused = screen.player_state === "paused";
  const phase = String(screen.phase ?? "step");
  const right = phase === "answer" && screen.answer_right === true;
  const finish: PlayerCommand = screen.step_reps !== undefined && phase === "step" ? "done" : "next";
  const quiet = phase !== "step" && !right;
  const media: StepMedia | null =
    screen.step_media_id === undefined
      ? null
      : { id: String(screen.step_media_id), kind: screen.step_media_kind === "video" ? "video" : "image" };
  const drawn = media ? null : drawnNow(screen, state.drawings, data);
  // These are the artifact's own settings, and an edit while AI works would cancel the remake.
  const locked = isBusy(state.remakes.get(String(screen.artifact_id)) ?? EMPTY_REQUEST);
  return (
    <div className="screen-body coach-page player">
      <FlowSteps at="coach" />
      <div className="screen-head">
        <IconButton label={text("player.leave")} onClick={actions.closeSession}>
          <BackIcon />
        </IconButton>
        <h2 className="screen-title">{screen.artifact_title}</h2>
      </div>
      <div className="player-status">
        <span className={`player-phase${paused ? " player-phase--paused" : quiet ? " player-phase--quiet" : ""}`}>
          {text(
            paused ? "player.paused" : right ? "player.right" : phase === "step" ? "player.playing" : `player.${phase}`,
          )}
        </span>
        <span>{placeOf(screen)}</span>
      </div>
      <div className="player-session">
        <span>
          {screen.session_seconds !== undefined &&
            text("player.session", { time: clock(Number(screen.session_seconds)) })}
        </span>
      </div>

      <div className={media || drawn ? "player-stage player-stage--media" : "player-stage"}>
        {media ? (
          <StepMediaView media={media} step={String(screen.step_text)} />
        ) : drawn ? (
          <MediaBox
            kind={drawn}
            label={text(`step_media.drawing_${drawn}`, { step: String(screen.step_text) })}
            waiting
          />
        ) : (
          <div className="player-add">
            {MEDIA_KINDS.map((kind) => {
              const Icon = MEDIA_ICONS[kind];
              const label = text(`step_media.add_${kind}`);
              return (
                <Button
                  key={kind}
                  variant="cancel"
                  aria-label={label}
                  title={label}
                  disabled={locked}
                  onClick={() => actions.drawCurrentStep(kind)}
                >
                  <Icon />
                  <span>{label}</span>
                </Button>
              );
            })}
          </div>
        )}
        <Dial screen={screen} quiet={quiet} />
      </div>
      <p className="player-step">{screen.step_text}</p>
      {screen.step_answer !== undefined && <p className="player-answer">{screen.step_answer}</p>}
      <p className="player-next">{nextOf(screen, phase)}</p>

      <Voice view={state.player} paused={paused} finish={finish} screen={screen} />

      <div className="player-controls">
        <Control label={text("player.repeat")} onClick={() => actions.playerCommand("repeat")}>
          <RepeatGlyph />
        </Control>
        <Control
          label={text(paused ? "player.resume" : "player.pause")}
          main
          onClick={() => actions.playerCommand(paused ? "resume" : "pause")}
        >
          {paused ? <PlayGlyph /> : <PauseGlyph />}
        </Control>
        <Control
          label={text(screen.step_seconds !== undefined ? "player.skip" : `player.${finish}`)}
          onClick={() => actions.playerCommand(finish)}
        >
          {finish === "done" ? <CheckGlyph /> : <SkipGlyph />}
        </Control>
      </div>

      <div className="player-playlist" role="group" aria-label={text("player.playlist")}>
        {PLAYLIST.map(([setting, label]) => {
          // Random has no end, whatever repeat is set to.
          const implied = setting === "repeat" && screen.random === true;
          return (
            <button
              key={setting}
              type="button"
              className="player-toggle"
              aria-pressed={implied || screen[setting] === true}
              disabled={locked || implied}
              onClick={() => actions.changePlaylist({ [setting]: screen[setting] !== true })}
            >
              {text(label)}
            </button>
          );
        })}
      </div>
      {locked && <p className="player-locked">{text("player.playlist_locked")}</p>}
      <Footer>
        <Button variant="cancel" onClick={() => actions.playerCommand("exit")}>
          {text("player.finish")}
        </Button>
      </Footer>
    </div>
  );
}

/** What AI draws now of the step on screen. */
function drawnNow(screen: ScreenState, drawings: readonly StepDrawing[], data: DataLayer): MediaKind | null {
  const artifacts = data.get("artifacts");
  const artifact = artifacts.status === "ready" ? artifactById(artifacts.value, screen.artifact_id) : undefined;
  if (!artifact) return null;
  const { steps } = artifact.document;
  const drawing = drawings.find(
    ({ artifactId, place }) =>
      artifactId === String(artifact.id) &&
      place.text === screen.step_text &&
      findStep(steps, place) === screen.step_index,
  );
  return drawing?.kind ?? null;
}

/** What comes after the step on screen, with its time or its count. */
function nextOf(screen: ScreenState, phase: string): string | null {
  const { next_step_text: next, next_step_seconds: seconds, next_step_reps: reps } = screen;
  if (phase === "ready") return text("player.starting");
  if (next === undefined) return screen.step_number === undefined ? null : text("player.last_step");
  const step = String(next);
  const amount = stepAmount({
    text: step,
    ...(seconds === undefined ? {} : { seconds: Number(seconds) }),
    ...(reps === undefined ? {} : { reps: Number(reps) }),
  });
  return amount === null ? text("player.next_up", { step }) : text("player.next_up_amount", { step, amount });
}

/** Steps drawn by chance have no end, so no total. */
const hasNoTotal = (screen: ScreenState) => screen.random === true;

/** Which step it is: of the round, or of the session where a round means nothing. */
const numberOf = (screen: ScreenState): number =>
  hasNoTotal(screen) ? Number(screen.steps_done ?? 0) + 1 : Number(screen.step_number ?? Number(screen.step_index) + 1);

function placeOf(screen: ScreenState): string {
  const { step_number: step, round_length: total, round_number: round } = screen;
  if (step === undefined || total === undefined || round === undefined) return "";
  if (hasNoTotal(screen)) return text("player.step", { step: numberOf(screen) });
  const place = { step: String(step), total: String(total), round: String(round) };
  return text(screen.repeat === true ? "player.step_in_round" : "player.step_of", place);
}

/** The part of the ring still full: of the seconds, or of the steps where nothing counts down. */
function partLeft(screen: ScreenState): number {
  const share = (left: unknown, whole: unknown) =>
    Number(whole) > 0 ? Math.max(0, Math.min(1, Number(left) / Number(whole))) : 1;
  const { step_seconds: seconds, step_number: step, round_length: total } = screen;
  if (screen.phase === "ready") return share(screen.seconds_left ?? timing.ready_seconds, timing.ready_seconds);
  if (seconds !== undefined && screen.phase !== "answer") return share(screen.seconds_left ?? seconds, seconds);
  return hasNoTotal(screen) || step === undefined || total === undefined
    ? 1
    : share(Number(total) - Number(step) + 1, total);
}

const RADIUS = 47;
const AROUND = 2 * Math.PI * RADIUS;

/** The number to look at: seconds left, times to do, or which step it is. The ring runs down around it. */
function Dial({ screen, quiet }: { screen: ScreenState; quiet: boolean }) {
  const { step_seconds: whole, step_reps: reps } = screen;
  const left = screen.seconds_left ?? whole;
  const timed = whole !== undefined && screen.phase !== "answer";
  const [count, unit] = timed
    ? [Number(left), Number(left) === 1 ? "unit_second" : "unit_seconds"]
    : reps !== undefined
      ? [Number(reps), Number(reps) === 1 ? "unit_rep" : "unit_reps"]
      : [numberOf(screen), "unit_step"];
  const part = partLeft(screen);
  return (
    <div className={quiet ? "player-dial player-dial--quiet" : "player-dial"}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle className="player-dial-track" cx="50" cy="50" r={RADIUS} />
        <circle
          className={part > 0 ? "player-dial-left" : "player-dial-left player-dial-left--none"}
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

/** What the microphone just caught. It fades in its own line, so nothing under it moves. */
function Heard({ heard }: { heard: PlayerView["heard"] }) {
  // The last words stay while they fade.
  const [last, setLast] = useState(heard);
  if (heard && heard !== last) setLast(heard);
  const shown = heard ?? last;
  const classes = ["player-heard"];
  if (heard) classes.push("player-heard--on");
  if (shown?.command) classes.push("player-heard--command");
  return (
    <p className={classes.join(" ")} aria-live="polite" aria-hidden={!heard}>
      {shown?.text}
    </p>
  );
}

/** Whether the coach listens and for what, what was heard, and what does not work with a way to try again. */
function Voice(props: { view: PlayerView; paused: boolean; finish: PlayerCommand; screen: ScreenState }) {
  const { view, paused, finish, screen } = props;
  const { mode, actions } = useApp();
  const { microphone, heard, issues } = view;
  const canRetry = issues.some((issue) => issue !== "speech_recognition_unsupported" && issue !== "insecure_page");
  const timed = screen.step_seconds !== undefined;
  const hint = paused
    ? "listening"
    : screen.step_has_answer
      ? "listening_answer"
      : timed
        ? "listening"
        : "listening_finish";
  // Where the coach waits for the user, the words that go on are the ones to know.
  const useful: PlayerCommand[] = paused
    ? ["resume", "repeat"]
    : hint === "listening_answer"
      ? [finish]
      : timed
        ? ["pause", "repeat", "next"]
        : ["next", "done"];
  const words = useful.map((command) => `"${wordFor(command)}"`);
  const commands =
    words.length === 1 ? words[0] : `${words.slice(0, -1).join(", ")}${text("player.or")}${words.at(-1)}`;
  const open = microphone === "listening";
  return (
    <>
      {mode === "live" && microphone !== "off" && (
        <div
          className={`player-microphone${open ? " player-microphone--open" : ""}${open && heard ? " player-microphone--hears" : ""}`}
        >
          <span className="player-microphone-dot" aria-hidden="true" />
          {text(`player.mic.${open ? hint : microphone}`, { commands })}
          <span className="player-wave" aria-hidden="true">
            {BARS.map((bar) => (
              <span key={bar} />
            ))}
          </span>
        </div>
      )}
      <Heard heard={heard} />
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
