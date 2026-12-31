import { useApp } from "../app/AppContext";
import { stepCount } from "../core/format";
import { text } from "../core/text";
import { useData } from "../data/data";
import { Button, IconButton } from "../shell/Button";
import { DeleteIcon } from "../shell/icons";
import { DataStatus } from "./DataStatus";
import { ExamplePrompts } from "./ExamplePrompts";

/** The user's artifacts, to open or delete, and a way to a new one. An empty list offers the example prompts too. */
export function ArtifactListScreen() {
  const { actions } = useApp();
  const artifacts = useData("artifacts");
  return (
    <div className="screen-body">
      <h2 className="screen-title">{text("artifact_list.title")}</h2>
      <Button className="create-open" onClick={actions.openCreate}>
        {text("artifact_list.create")}
      </Button>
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
