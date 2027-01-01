import { useApp } from "../app/AppContext";
import { stepCount } from "../core/format";
import { text } from "../core/text";
import { useData } from "../data/data";
import { Button, IconButton } from "../shell/Button";
import { DeleteIcon } from "../shell/icons";
import { DataStatus } from "./DataStatus";
import { ExamplePrompts } from "./ExamplePrompts";

/** The user's artifacts, to open or delete, and ways to a new one, with AI or by hand. A desktop has a column of switches right of them, for which ones AI can read. An empty list offers the example prompts too. */
export function ArtifactListScreen() {
  const { actions } = useApp();
  const artifacts = useData("artifacts");
  return (
    <div className="screen-body list-page list-page--access">
      <div className="list-head">
        <h2 className="screen-title">{text("artifact_list.title")}</h2>
        <Button onClick={actions.openCreate}>{text("artifact_list.create")}</Button>
        <Button variant="cancel" onClick={() => actions.navigate({ screen: "create_manual" })}>
          {text("artifact_list.create_manual")}
        </Button>
        {artifacts.status === "ready" && artifacts.value.length > 0 && (
          <div className="ai-access ai-access-head">
            <h3 className="ai-access-title">{text("artifact_list.ai_access")}</h3>
            <p className="ai-access-description">{text("artifact_list.ai_access_description")}</p>
          </div>
        )}
      </div>
      <DataStatus data={artifacts} />
      {artifacts.status === "ready" && artifacts.value.length === 0 && (
        <>
          <p className="card-text">{text("artifact_list.empty_title")}</p>
          <ExamplePrompts />
        </>
      )}
      {artifacts.status === "ready" && artifacts.value.length > 0 && (
        <ul className="rows">
          {artifacts.value.map(({ id, document: { title, description, steps, ai_can_read } }) => (
            <li key={id} className="card row">
              <button
                type="button"
                className="row-open"
                aria-label={text("artifact_list.open", { title })}
                onClick={() => actions.navigate({ screen: "artifact", artifact_id: String(id) })}
              >
                <span className="row-title">{title}</span>
                {description && <span className="row-detail">{description}</span>}
                <span className="row-detail">{stepCount(steps.length)}</span>
              </button>
              <IconButton
                label={text("artifact_list.delete", { title })}
                onClick={() => actions.askDelete({ kind: "artifacts", id: String(id), title })}
              >
                <DeleteIcon />
              </IconButton>
              <span className="ai-access-line" aria-hidden="true" />
              <button
                type="button"
                role="switch"
                className="ai-access ai-access-switch"
                aria-label={text("artifact_list.ai_access_of", { title })}
                aria-checked={ai_can_read}
                onClick={() => actions.setAiAccess(String(id), !ai_can_read)}
              >
                <span className="switch" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
