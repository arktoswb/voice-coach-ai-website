import { useApp } from "../app/AppContext";
import type { ScreenState } from "../app/state";
import { stepAmount } from "../core/format";
import { text } from "../core/text";
import { useData } from "../data/data";
import { artifactById, type Artifact } from "../data/shapes";
import { Button, IconButton } from "../shell/Button";
import { BackIcon } from "../shell/icons";
import { DataStatus } from "./DataStatus";
import { PlaceholderScreen } from "./PlaceholderScreen";

const PLAYLIST = ["shuffle", "random", "repeat"] as const;

/** Whether the artifact is another version than the screen recorded. Unknown counts as no. */
function changedSince(screen: ScreenState, artifact: Artifact): boolean {
  // Times, not text: the feed and the API write the same time differently.
  const [seen, now] = [screen.artifact_updated_at, artifact.updated_at].map((time) => Date.parse(String(time)));
  return !Number.isNaN(seen) && !Number.isNaN(now) && seen !== now;
}

/** One open artifact: its description, how it plays, and its steps. */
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
  const playlistOn = PLAYLIST.filter((setting) => playlist[setting]);
  return (
    <div className="screen-body">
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
      {playlistOn.length > 0 && (
        <p className="card-text card-text--dim">
          {playlistOn.map((setting) => text(`artifact.${setting}`)).join(", ")}
        </p>
      )}
      <Button className="artifact-start" onClick={() => actions.startPlayer(String(artifact.id))}>
        {text("artifact.start")}
      </Button>
      <h3 className="artifact-label">{text("artifact.steps")}</h3>
      <ol className="artifact-steps">
        {steps.map((step, index) => (
          <li key={index} className="artifact-step">
            <span className="artifact-step-number">{index + 1}</span>
            <span className="artifact-step-text">
              {step.text}
              {step.answer && (
                <span className="artifact-step-answer">{text("artifact.answer", { answer: step.answer })}</span>
              )}
            </span>
            <span className="artifact-step-amount">{stepAmount(step)}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
