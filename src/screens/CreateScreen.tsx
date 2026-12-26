import { useApp } from "../app/AppContext";
import { text } from "../core/text";
import { Button, IconButton } from "../shell/Button";
import { BackIcon } from "../shell/icons";

/** The create box and the request it sent. While AI writes, it waits; a failed request can be changed and sent again. */
export function CreateScreen() {
  const { state, actions } = useApp();
  const { prompt, status, error } = state.create;
  const busy = status === "starting" || status === "waiting";
  return (
    <div className="screen-body">
      <div className="screen-head">
        <IconButton label={text("artifact.to_list")} onClick={() => actions.navigate({ screen: "artifact_list" })}>
          <BackIcon />
        </IconButton>
        <h2 className="screen-title">{text("create.title")}</h2>
      </div>
      <label className="login-label" htmlFor="create-prompt">
        {text("create.label")}
      </label>
      <textarea
        id="create-prompt"
        className="field create-prompt"
        rows={5}
        value={prompt}
        placeholder={text("create.placeholder")}
        readOnly={busy}
        onChange={(event) => actions.editPrompt(event.target.value)}
      />
      <Button className="create-submit" disabled={busy || !prompt.trim()} onClick={actions.submitCreate}>
        {text("create.submit")}
      </Button>
      <div aria-live="polite">
        {busy && <p className="card-text create-status">{text("create.waiting")}</p>}
        {status === "gave_up" && <p className="card-text create-status">{text("create.gave_up")}</p>}
        {status === "failed" && (
          <div className="card card--error create-status">
            <p className="card-text">{error}</p>
          </div>
        )}
      </div>
    </div>
  );
}
