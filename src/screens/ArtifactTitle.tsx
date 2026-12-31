import { useRef, useState } from "react";
import { config } from "../core/config";
import { oneLine, text } from "../core/text";
import { IconButton } from "../shell/Button";
import { EditIcon } from "../shell/icons";

/** The open artifact's title, changed in place: kept by Enter or by leaving it, left as it was by Escape. */
export function ArtifactTitle(props: { title: string; disabled: boolean; onChange: (title: string) => void }) {
  const { title, disabled, onChange } = props;
  const [draft, setDraft] = useState<string | null>(null);
  // Escape and Enter take the field away, which some browsers tell as leaving it.
  const done = useRef(false);

  if (draft === null || disabled)
    return (
      <>
        <h2 className="screen-title">{title}</h2>
        <IconButton
          className="steps-button"
          label={text("artifact.title.edit")}
          disabled={disabled}
          onClick={() => {
            done.current = false;
            setDraft(title);
          }}
        >
          <EditIcon />
        </IconButton>
      </>
    );

  const finish = (keep: boolean) => {
    if (done.current) return;
    done.current = true;
    setDraft(null);
    const next = oneLine(draft);
    if (keep && next && next !== title) onChange(next);
  };
  return (
    <input
      className="field"
      autoFocus
      aria-label={text("artifact.title.label")}
      maxLength={config["content/artifact_editing.json"].limits.title_max_length}
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => finish(true)}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Enter") finish(true);
        if (event.key === "Escape") finish(false);
      }}
    />
  );
}
