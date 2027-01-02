import { useApp } from "../app/AppContext";
import { drawnIn, MANUAL_ID } from "../app/state";
import { config } from "../core/config";
import { text } from "../core/text";
import { Button, IconButton } from "../shell/Button";
import { BackIcon } from "../shell/icons";
import { Footer } from "./CoachParts";
import { StepsEditor } from "./StepsEditor";

/** Writes a new artifact by hand, without AI: its title and steps. The rest is set on its page, which opens next. */
export function CreateManualScreen() {
  const { state, actions } = useApp();
  const { title, quiz, steps, step_kind, saving, error } = state.manual;
  return (
    <div className="screen-body coach-page">
      <div className="screen-head">
        <IconButton label={text("artifact.to_list")} onClick={() => actions.navigate({ screen: "artifact_list" })}>
          <BackIcon />
        </IconButton>
        <h2 className="screen-title">{text("create_manual.title")}</h2>
      </div>
      <fieldset className="artifact-edit" disabled={saving}>
        <label className="login-label" htmlFor="manual-title">
          {text("create_manual.name")}
        </label>
        <input
          id="manual-title"
          className="field"
          autoComplete="off"
          placeholder={text("create_manual.name_placeholder")}
          maxLength={config["content/artifact_editing.json"].limits.title_max_length}
          value={title}
          onChange={(event) => actions.editManual({ title: event.target.value })}
        />
        <h3 className="artifact-label">{text("create_manual.steps")}</h3>
        <StepsEditor
          steps={steps}
          kind={step_kind}
          minSteps={0}
          quiz={{ on: quiz, onChange: (on) => actions.editManual({ quiz: on }) }}
          onChange={(change) => actions.editManual(change)}
          drawing={{
            now: drawnIn(state.drawings, MANUAL_ID, steps),
            onDraw: (index, kind) => actions.openDrawing(MANUAL_ID, index, kind),
          }}
        >
          <p className="artifact-how">{text("create_manual.hint")}</p>
        </StepsEditor>
      </fieldset>
      <div aria-live="polite">
        {error !== null && (
          <div className="card card--error ai-request-status">
            <p className="card-text">{error}</p>
          </div>
        )}
      </div>
      <Footer>
        <Button disabled={saving || !title.trim() || steps.length === 0} onClick={actions.submitManual}>
          {text("create_manual.submit")}
        </Button>
      </Footer>
    </div>
  );
}
