import { useApp } from "../app/AppContext";
import type { DrawingDraft } from "../app/state";
import { fileUrl } from "../core/api";
import { text } from "../core/text";
import type { MediaReference } from "../data/shapes";
import { Button } from "../shell/Button";
import { ModalWindow } from "../shell/ModalWindow";

/** In the order the service gives them. */
const SOURCES = ["this_artifact", "other_artifact", "default"] as const;

/** Asks which image AI takes the style from, before it makes an image or a video of a step. The service's first one is picked. */
export function DrawStepWindow() {
  const { state, actions } = useApp();
  const draft = state.drawingDraft;
  return (
    <ModalWindow
      open={state.overlay === "draw_step"}
      title={draft ? text(`step_media.pick_${draft.kind}`) : ""}
      onClose={actions.closeOverlay}
    >
      {draft && <Picker draft={draft} />}
    </ModalWindow>
  );
}

function Picker({ draft }: { draft: DrawingDraft }) {
  const { actions } = useApp();
  const { place, kind, references, picked, error } = draft;
  return (
    <>
      <p className="draw-step-name">{place.text}</p>
      <p className="draw-step-hint">{text("step_media.pick_hint")}</p>
      <div aria-live="polite">
        {error !== null ? (
          <div className="card card--error">
            <p className="card-text">{error}</p>
            <Button className="card-action" onClick={actions.retryReferences}>
              {text("common.retry")}
            </Button>
          </div>
        ) : (
          !references && <p className="draw-step-hint">{text("common.loading")}</p>
        )}
      </div>
      {references &&
        SOURCES.map((source) => {
          const offered = references.filter((one) => one.source === source);
          if (offered.length === 0) return null;
          return (
            <fieldset key={source} className="references">
              <legend className="references-label">{text(`step_media.sources.${source}`)}</legend>
              <div className="references-grid">
                {offered.map((one) => (
                  <Reference
                    key={`${one.reference.type} ${one.reference.id}`}
                    offered={one}
                    picked={one === picked}
                    onPick={() => actions.pickReference(one)}
                  />
                ))}
              </div>
            </fieldset>
          );
        })}
      <div className="draw-step-actions">
        <Button variant="cancel" onClick={actions.closeOverlay}>
          {text("common.cancel")}
        </Button>
        <Button disabled={!picked} onClick={actions.submitDrawing}>
          {text(`step_media.make_${kind}`)}
        </Button>
      </div>
    </>
  );
}

function Reference({ offered, picked, onPick }: { offered: MediaReference; picked: boolean; onPick: () => void }) {
  return (
    <label className={picked ? "reference reference--picked" : "reference"}>
      <input type="radio" name="step-reference" checked={picked} onChange={onPick} />
      <img className="step-media" src={fileUrl(offered.still_url)} alt="" loading="lazy" />
      <span className="reference-name">{offered.name}</span>
    </label>
  );
}
