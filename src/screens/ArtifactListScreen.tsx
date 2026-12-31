import { useApp } from "../app/AppContext";
import { stepCount } from "../core/format";
import { text } from "../core/text";
import { useData } from "../data/data";
import { Button, IconButton } from "../shell/Button";
import { DeleteIcon } from "../shell/icons";
import { DataStatus } from "./DataStatus";
import { ExamplePrompts } from "./ExamplePrompts";

/** The user's artifacts, to open or delete, and ways to a new one, with AI or by hand. An empty list offers the example prompts too. */
export function ArtifactListScreen() {
  const { actions } = useApp();
  const artifacts = useData("artifacts");
  return (
    <div className="screen-body">
      <h2 className="screen-title">{text("artifact_list.title")}</h2>
      <div className="create-ways">
        <Button onClick={actions.openCreate}>{text("artifact_list.create")}</Button>
        <Button variant="cancel" onClick={() => actions.navigate({ screen: "create_manual" })}>
          {text("artifact_list.create_manual")}
        </Button>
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
          {artifacts.value.map(({ id, document: { title, description, steps } }) => (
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
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
