import { useRef } from "react";
import { useApp } from "../app/AppContext";
import { text } from "../core/text";
import { IconButton } from "../shell/Button";
import { useData } from "../data/data";
import { BackIcon } from "../shell/icons";
import { AiRequestBox } from "./AiRequestBox";
import { ExamplePrompts } from "./ExamplePrompts";

/** The create box and the request it sent. While AI writes, it waits; an empty box offers examples; a failed request can be changed and sent again. */
export function CreateScreen() {
  const { state, actions } = useApp();
  const { prompt, status } = state.create;
  const box = useRef<HTMLTextAreaElement>(null);
  const examples = useData("example_prompts");
  // Not over the user's own words, which a pick would replace.
  const isExample = examples.status === "ready" && examples.value.some((example) => example.prompt === prompt);
  return (
    <div className="screen-body">
      <div className="screen-head">
        <IconButton label={text("artifact.to_list")} onClick={() => actions.navigate({ screen: "artifact_list" })}>
          <BackIcon />
        </IconButton>
        <h2 className="screen-title">{text("create.title")}</h2>
      </div>
      <AiRequestBox
        id="create-prompt"
        words="create"
        rows={5}
        request={state.create}
        boxRef={box}
        onEdit={actions.editPrompt}
        onSubmit={actions.submitCreate}
      />
      {status === "draft" && (!prompt.trim() || isExample) && <ExamplePrompts onPick={() => box.current?.focus()} />}
    </div>
  );
}
