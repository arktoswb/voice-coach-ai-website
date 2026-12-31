import { useRef, useState, type KeyboardEvent } from "react";
import { useApp } from "../app/AppContext";
import { config } from "../core/config";
import { stepAmount } from "../core/format";
import { text } from "../core/text";
import type { ArtifactStep } from "../data/shapes";
import {
  added,
  keysOf,
  kindOf,
  measured,
  moved,
  rememberAmounts,
  stepped,
  type Amounts,
  type StepKind,
} from "../data/steps";
import { IconButton } from "../shell/Button";
import { ChevronDownIcon, ChevronUpIcon, CloseIcon, EditIcon } from "../shell/icons";
import { Switch } from "./CoachParts";

const { limits } = config["content/artifact_editing.json"];
/** Two buttons for three kinds: pressing the one that is on measures nothing. */
const MEASURES = ["counted", "timed"] as const;

const oneLine = (value: string) => value.replace(/\s+/g, " ").trim();

/** How the steps are measured: by count, by time, or not. */
export function MeasurePicker({ artifactId, steps }: { artifactId: string; steps: ArtifactStep[] }) {
  const { actions } = useApp();
  const amounts = useRef<Amounts>(new Map());
  const kind = kindOf(steps);
  const measure = (next: StepKind) => {
    rememberAmounts(amounts.current, steps);
    actions.changeSteps(artifactId, measured(steps, next, amounts.current));
  };
  return (
    <div className="segments" role="group" aria-label={text("artifact.measure.label")}>
      {MEASURES.map((one) => (
        <button
          key={one}
          type="button"
          className="segment"
          aria-pressed={kind === one}
          onClick={() => measure(kind === one ? "unmeasured" : one)}
        >
          {text(`artifact.measure.${one}`)}
        </button>
      ))}
    </div>
  );
}

/** The steps in their order, each to rename, measure, move and remove, and a line to add one. */
export function StepsEditor({ artifactId, steps }: { artifactId: string; steps: ArtifactStep[] }) {
  const { actions } = useApp();
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  // Off each time the page opens, so a quiz is not given away before it is played.
  const [showAnswers, setShowAnswers] = useState(false);
  const keys = keysOf(steps);
  const kind = kindOf(steps);
  const asks = steps.some((step) => step.answer);
  const full = steps.length >= limits.max_steps;

  const save = (next: ArtifactStep[]) => actions.changeSteps(artifactId, { steps: next, step_kind: kind });
  const replace = (index: number, step: ArtifactStep) => save(steps.map((one, at) => (at === index ? step : one)));
  const add = () => {
    const name = oneLine(draft);
    if (!name || full) return;
    const change = added(steps, name);
    actions.changeSteps(artifactId, change);
    setDraft("");
    // A question needs its answer next.
    if (asks) setEditing(keysOf(change.steps).at(-1)!);
  };

  return (
    <div className="steps">
      {asks && (
        <div className="steps-answers">
          <Switch
            title={text("artifact.show_answers.title")}
            description={text("artifact.show_answers.description")}
            on={showAnswers}
            onChange={setShowAnswers}
          />
        </div>
      )}
      <ol className="steps-list">
        {steps.map((step, index) => {
          const key = keys[index];
          const named = { step: step.text };
          return (
            <li key={key} className="steps-item">
              <div className="steps-top">
                <span className="artifact-step-number">{index + 1}</span>
                {editing === key ? (
                  <StepFields
                    step={step}
                    // One without an answer yet gives nothing away.
                    asks={asks && (showAnswers || !step.answer)}
                    onDone={(next) => {
                      setEditing(null);
                      if (next.text !== step.text || next.answer !== step.answer) replace(index, next);
                    }}
                  />
                ) : (
                  <>
                    <span className="artifact-step-text">
                      {step.text}
                      {showAnswers && step.answer && (
                        <span className="artifact-step-answer">{text("artifact.answer", { answer: step.answer })}</span>
                      )}
                    </span>
                    <IconButton
                      className="steps-button"
                      label={text("artifact.edit.rename", named)}
                      onClick={() => setEditing(key)}
                    >
                      <EditIcon />
                    </IconButton>
                  </>
                )}
                <IconButton
                  className="steps-button"
                  label={text("artifact.edit.remove", named)}
                  // The service keeps no artifact without steps.
                  disabled={steps.length === 1}
                  onClick={() => save(steps.filter((_, at) => at !== index))}
                >
                  <CloseIcon />
                </IconButton>
              </div>
              <div className="steps-controls">
                {kind !== "unmeasured" && (
                  <Stepper step={step} onChange={(amount) => replace(index, { ...step, ...amount })} />
                )}
                <span className="steps-spacer" />
                <IconButton
                  className="steps-button"
                  label={text("artifact.edit.up", named)}
                  disabled={index === 0}
                  onClick={() => actions.changeSteps(artifactId, moved(steps, index, index - 1))}
                >
                  <ChevronUpIcon />
                </IconButton>
                <IconButton
                  className="steps-button"
                  label={text("artifact.edit.down", named)}
                  disabled={index === steps.length - 1}
                  onClick={() => actions.changeSteps(artifactId, moved(steps, index, index + 1))}
                >
                  <ChevronDownIcon />
                </IconButton>
              </div>
            </li>
          );
        })}
      </ol>
      <form
        className="steps-add"
        onSubmit={(event) => {
          event.preventDefault();
          add();
        }}
      >
        <input
          className="field"
          aria-label={text("artifact.edit.add")}
          placeholder={text(full ? "artifact.edit.full" : "artifact.edit.add")}
          maxLength={limits.text_max_length}
          disabled={full}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
        <button type="submit" className="steps-add-button" aria-label={text("artifact.edit.add_now")} disabled={full}>
          +
        </button>
      </form>
    </div>
  );
}

/** A step's words, changed in place: kept by Enter or by leaving them, left as they were by Escape. */
function StepFields(props: { step: ArtifactStep; asks: boolean; onDone: (step: ArtifactStep) => void }) {
  const { step, asks, onDone } = props;
  const [name, setName] = useState(step.text);
  const [answer, setAnswer] = useState(step.answer ?? "");
  // Escape and Enter take the fields away, which some browsers tell as leaving them.
  const done = useRef(false);
  const finish = (next: ArtifactStep) => {
    if (done.current) return;
    done.current = true;
    onDone(next);
  };
  const keep = () => {
    const next: ArtifactStep = { ...step, text: oneLine(name) || step.text };
    // A hidden answer stays as it is.
    if (asks) {
      delete next.answer;
      if (oneLine(answer)) next.answer = oneLine(answer);
    }
    finish(next);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter") keep();
    if (event.key === "Escape") finish(step);
  };
  return (
    <div
      className="steps-fields"
      onKeyDown={onKeyDown}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) keep();
      }}
    >
      <input
        className="field"
        autoFocus
        aria-label={text("artifact.edit.name")}
        maxLength={limits.text_max_length}
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      {asks && (
        <input
          className="field"
          aria-label={text("artifact.edit.answer")}
          placeholder={text("artifact.edit.answer")}
          maxLength={limits.answer_max_length}
          value={answer}
          onChange={(event) => setAnswer(event.target.value)}
        />
      )}
    </div>
  );
}

function Stepper(props: { step: ArtifactStep; onChange: (amount: Pick<ArtifactStep, "seconds" | "reps">) => void }) {
  const { step, onChange } = props;
  const [less, more] = [stepped(step, -1), stepped(step, 1)];
  return (
    <div className="stepper">
      <button
        type="button"
        aria-label={text("artifact.edit.less", { step: step.text })}
        disabled={!less}
        onClick={() => less && onChange(less)}
      >
        −
      </button>
      <span className="stepper-value">{stepAmount(step)}</span>
      <button
        type="button"
        aria-label={text("artifact.edit.more", { step: step.text })}
        disabled={!more}
        onClick={() => more && onChange(more)}
      >
        +
      </button>
    </div>
  );
}
