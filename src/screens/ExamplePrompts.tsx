import { useApp } from "../app/AppContext";
import { text } from "../core/text";
import { useData } from "../data/data";
import { DataStatus } from "./DataStatus";

/** One card per example. A pick fills the create box with it, to change and send. */
export function ExamplePrompts({ onPick }: { onPick?: () => void }) {
  const { actions } = useApp();
  const examples = useData("example_prompts");
  return (
    <>
      <p className="card-text card-text--dim examples-hint">{text("create.examples")}</p>
      <DataStatus data={examples} />
      {examples.status === "ready" && (
        <ul className="rows">
          {examples.value.map((example) => (
            <li key={example.id} className="card row">
              <button
                type="button"
                className="row-open"
                onClick={() => {
                  actions.pickExample(example);
                  onPick?.();
                }}
              >
                <span className="row-title">{example.title}</span>
                <span className="row-detail">{example.prompt}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
