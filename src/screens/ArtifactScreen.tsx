import { useApp } from "../app/AppContext";
import { EMPTY_REQUEST, isBusy, type ScreenState } from "../app/state";
import { clock } from "../core/format";
import { text } from "../core/text";
import { useData } from "../data/data";
import { artifactById, type Artifact, type MediaKind } from "../data/shapes";
import { findStep, kindOf } from "../data/steps";
import { wordFor } from "../player/commands";
import { isEndless } from "../player/playlist";
import { Button, IconButton } from "../shell/Button";
import { BackIcon } from "../shell/icons";
import { AiRequestBox } from "./AiRequestBox";
import { FlowSteps, Footer, Summary, Switch } from "./CoachParts";
import { DataStatus } from "./DataStatus";
import { ArtifactDescription, ArtifactTitle } from "./EditInPlace";
import { PlaceholderScreen } from "./PlaceholderScreen";
import { StepsEditor } from "./StepsEditor";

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
function numbersOf(steps: Steps, endless: boolean): [string, string][] {
  const sum = (of: "seconds" | "reps") => steps.reduce((total, step) => total + (step[of] ?? 0), 0);
  const [seconds, reps] = [sum("seconds"), sum("reps")];
  const items: [string, string][] = [[String(steps.length), text("artifact.steps").toLowerCase()]];
  if (seconds > 0) items.push([clock(seconds), text("artifact.planned")]);
  if (reps > 0) items.push([String(reps), text("artifact.total_reps")]);
  items.push(endless ? [text("artifact.endless"), text("artifact.rounds")] : ["1", text("artifact.round")]);
  return items;
}

/** One open artifact, ready to play: its title, description and steps to edit, by hand or by asking AI, how they are played, whether AI can read it, and the start. */
export function ArtifactScreen({ screen }: { screen: ScreenState }) {
  const { mode, state, actions } = useApp();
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

  const id = String(artifact.id);
  const { title, description, steps, playlist, remake_placeholders, ai_can_read } = artifact.document;
  const remake = state.remakes.get(id) ?? EMPTY_REQUEST;
  // An edit while AI works would cancel the remake.
  const locked = isBusy(remake);
  const drawnNow = new Map<number, MediaKind>();
  for (const { artifactId, place, kind } of state.drawings) {
    const at = artifactId === id ? findStep(steps, place) : null;
    if (at !== null) drawnNow.set(at, kind);
  }
  // As the user saw them, for a replay: the artifact may have been changed since.
  const isOn = (setting: (typeof PLAYLIST)[number]) => (screen[setting] ?? playlist[setting]) === true;
  return (
    <div className="screen-body coach-page">
      <FlowSteps at="setup" />
      <div className="screen-head">
        <IconButton label={text("artifact.to_list")} onClick={toList}>
          <BackIcon />
        </IconButton>
        <ArtifactTitle key={id} value={title} disabled={locked} onChange={(next) => actions.changeTitle(id, next)} />
      </div>
      {mode === "replay" && changedSince(screen, artifact) && (
        <p className="card-text card-text--dim">{text("replay.artifact_changed")}</p>
      )}
      <ArtifactDescription
        key={`description-${id}`}
        value={description}
        disabled={locked}
        onChange={(next) => actions.changeDescription(id, next)}
      />
      <AiRequestBox
        key={`remake-${id}`}
        id="remake-prompt"
        words="remake"
        rows={2}
        request={remake}
        suggestions={remake_placeholders}
        onEdit={(prompt) => actions.editRemake(id, prompt)}
        onSubmit={() => actions.submitRemake(id)}
      />
      <fieldset className="artifact-edit" disabled={locked}>
        <StepsEditor
          // Its answers hide each time the page opens, so a quiz is not given away before it is played.
          key={id}
          steps={steps}
          // The service keeps no artifact without steps.
          minSteps={1}
          onChange={(change) => actions.changeSteps(id, change)}
          drawing={{ now: drawnNow, onDraw: (index, kind) => actions.openDrawing(id, index, kind) }}
        >
          <p className="artifact-how">{howOf(steps)}</p>
        </StepsEditor>
        <h3 className="artifact-label">{text("artifact.playback")}</h3>
        <div className="switches">
          {PLAYLIST.map((setting) => {
            // Random has no end, whatever repeat is set to.
            const implied = setting === "repeat" && isOn("random");
            return (
              <Switch
                key={setting}
                title={text(`artifact.settings.${setting}.title`)}
                description={text(implied ? "artifact.repeat_implied" : `artifact.settings.${setting}.description`)}
                on={implied || isOn(setting)}
                disabled={implied}
                onChange={(on) => actions.changePlaylist({ [setting]: on })}
              />
            );
          })}
        </div>
      </fieldset>
      <h3 className="artifact-label">{text("artifact.ai_access.label")}</h3>
      <div className="switches">
        <Switch
          title={text("artifact.ai_access.title")}
          description={text("artifact.ai_access.description")}
          on={ai_can_read}
          onChange={(on) => actions.setAiAccess(id, on)}
        />
      </div>
      <Summary items={numbersOf(steps, isEndless({ random: isOn("random"), repeat: isOn("repeat") }))} />
      <Footer>
        <Button onClick={() => actions.startPlayer(id)}>{text("artifact.start")}</Button>
      </Footer>
    </div>
  );
}
