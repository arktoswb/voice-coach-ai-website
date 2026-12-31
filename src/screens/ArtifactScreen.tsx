import { useApp } from "../app/AppContext";
import type { ScreenState } from "../app/state";
import { clock } from "../core/format";
import { text } from "../core/text";
import { useData } from "../data/data";
import { artifactById, type Artifact } from "../data/shapes";
import { kindOf } from "../data/steps";
import { wordFor } from "../player/commands";
import { Button, IconButton } from "../shell/Button";
import { BackIcon } from "../shell/icons";
import { FlowSteps, Footer, Summary, Switch } from "./CoachParts";
import { DataStatus } from "./DataStatus";
import { PlaceholderScreen } from "./PlaceholderScreen";
import { MeasurePicker, StepsEditor } from "./StepsEditor";

const PLAYLIST = ["shuffle", "random", "repeat"] as const;

/** Whether the artifact is another version than the screen recorded. Unknown counts as no. */
function changedSince(screen: ScreenState, artifact: Artifact): boolean {
  // Times, not text: the feed and the API write the same time differently.
  const [seen, now] = [screen.artifact_updated_at, artifact.updated_at].map((time) => Date.parse(String(time)));
  return !Number.isNaN(seen) && !Number.isNaN(now) && seen !== now;
}

type Steps = Artifact["document"]["steps"];

/** What the coach does with these steps. The service measures all steps of an artifact alike. */
function howOf(steps: Steps): string {
  if (steps.some((step) => step.answer)) return text("artifact.how.quiz");
  const kind = kindOf(steps);
  return text(`artifact.how.${kind}`, { word: `"${wordFor(kind === "counted" ? "done" : "next")}"` });
}

/** One round in numbers, and how many there are. */
function numbersOf(steps: Steps, repeat: boolean): [string, string][] {
  const sum = (of: "seconds" | "reps") => steps.reduce((total, step) => total + (step[of] ?? 0), 0);
  const [seconds, reps] = [sum("seconds"), sum("reps")];
  const items: [string, string][] = [[String(steps.length), text("artifact.steps").toLowerCase()]];
  if (seconds > 0) items.push([clock(seconds), text("artifact.planned")]);
  if (reps > 0) items.push([String(reps), text("artifact.total_reps")]);
  items.push(repeat ? [text("artifact.endless"), text("artifact.rounds")] : ["1", text("artifact.round")]);
  return items;
}

/** One open artifact, ready to play: its steps to edit, how they are played, and the start. */
export function ArtifactScreen({ screen }: { screen: ScreenState }) {
  const { mode, actions } = useApp();
  const artifacts = useData("artifacts");
  const toList = () => actions.navigate({ screen: "artifact_list" });
  const artifact = artifacts.status === "ready" ? artifactById(artifacts.value, screen.artifact_id) : undefined;

  if (!artifact) {
    // A replay still knows what the session recorded of it.
    if (mode === "replay") {
      const title = screen.artifact_title;
      const message = title
        ? text("replay.artifact_not_passed", { title: String(title) })
        : text("replay.data_not_passed");
      return <PlaceholderScreen screen={screen} message={message} />;
    }
    if (artifacts.status !== "ready")
      return (
        <div className="screen-body">
          <DataStatus data={artifacts} />
        </div>
      );
    return (
      <div className="screen-body">
        <div className="card">
          <p className="card-text">{text("artifact.not_found")}</p>
          <Button className="card-action" onClick={toList}>
            {text("artifact.to_list")}
          </Button>
        </div>
      </div>
    );
  }

  const { title, description, steps, playlist } = artifact.document;
  // As the user saw them, for a replay: the artifact may have been changed since.
  const isOn = (setting: (typeof PLAYLIST)[number]) => (screen[setting] ?? playlist[setting]) === true;
  return (
    <div className="screen-body coach-page">
      <FlowSteps at="setup" />
      <div className="screen-head">
        <IconButton label={text("artifact.to_list")} onClick={toList}>
          <BackIcon />
        </IconButton>
        <h2 className="screen-title">{title}</h2>
      </div>
      {mode === "replay" && changedSince(screen, artifact) && (
        <p className="card-text card-text--dim">{text("replay.artifact_changed")}</p>
      )}
      {description && <p className="card-text">{description}</p>}
      <MeasurePicker key={`measure ${artifact.id}`} artifactId={String(artifact.id)} steps={steps} />
      <p className="artifact-how">{howOf(steps)}</p>
      <StepsEditor key={`steps ${artifact.id}`} artifactId={String(artifact.id)} steps={steps} />
      <h3 className="artifact-label">{text("artifact.playback")}</h3>
      <div className="switches">
        {PLAYLIST.map((setting) => (
          <Switch
            key={setting}
            title={text(`artifact.settings.${setting}.title`)}
            description={text(`artifact.settings.${setting}.description`)}
            on={isOn(setting)}
            onChange={(on) => actions.changePlaylist({ [setting]: on })}
          />
        ))}
      </div>
      <Summary items={numbersOf(steps, isOn("repeat"))} />
      <Footer>
        <Button onClick={() => actions.startPlayer(String(artifact.id))}>{text("artifact.start")}</Button>
      </Footer>
    </div>
  );
}
