import { useRef, useState, type ChangeEvent, type KeyboardEvent } from "react";
import { config } from "../core/config";
import { oneLine, text } from "../core/text";
import { IconButton } from "../shell/Button";
import { EditIcon } from "../shell/icons";

const { limits } = config["content/artifact_editing.json"];

interface EditProps {
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}

/** A line changed in place: kept by Enter or by leaving it, left as it was by Escape. */
function useDraft({ value, disabled, onChange }: EditProps, canBeEmpty: boolean) {
  const [draft, setDraft] = useState<string | null>(null);
  // Escape and Enter take the field away, which some browsers tell as leaving it.
  const done = useRef(false);
  const finish = (keep: boolean) => {
    if (done.current || draft === null) return;
    done.current = true;
    setDraft(null);
    const next = oneLine(draft);
    if (keep && (next || canBeEmpty) && next !== value) onChange(next);
  };
  return {
    editing: draft !== null && !disabled,
    start: () => {
      done.current = false;
      setDraft(value);
    },
    field: {
      className: "field",
      autoFocus: true,
      value: draft ?? "",
      onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setDraft(event.target.value),
      onBlur: () => finish(true),
      onKeyDown: (event: KeyboardEvent) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Escape") finish(false);
        if (event.key !== "Enter") return;
        // No line break in the field, which is on its way out.
        event.preventDefault();
        finish(true);
      },
    },
  };
}

/** The open artifact's title. */
export function ArtifactTitle(props: EditProps) {
  const { editing, start, field } = useDraft(props, false);
  if (editing)
    return <input {...field} aria-label={text("artifact.title.label")} maxLength={limits.title_max_length} />;
  return (
    <>
      <h2 className="screen-title">{props.value}</h2>
      <IconButton
        className="steps-button"
        label={text("artifact.title.edit")}
        disabled={props.disabled}
        onClick={start}
      >
        <EditIcon />
      </IconButton>
    </>
  );
}

/** The open artifact's description, or a way to add one. It is one line, which can be long enough to wrap. */
export function ArtifactDescription(props: EditProps) {
  const { value, disabled } = props;
  const { editing, start, field } = useDraft(props, true);
  if (editing)
    return (
      <textarea
        {...field}
        rows={3}
        aria-label={text("artifact.description.label")}
        maxLength={limits.description_max_length}
      />
    );
  if (!value)
    return (
      <button type="button" className="artifact-description-add" disabled={disabled} onClick={start}>
        {text("artifact.description.add")}
      </button>
    );
  return (
    <div className="artifact-description">
      <p className="card-text">{value}</p>
      <IconButton
        className="steps-button"
        label={text("artifact.description.edit")}
        disabled={disabled}
        onClick={start}
      >
        <EditIcon />
      </IconButton>
    </div>
  );
}
