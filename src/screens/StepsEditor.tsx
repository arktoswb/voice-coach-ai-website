import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { config } from "../core/config";
import { stepAmount } from "../core/format";
import { oneLine, text } from "../core/text";
import type { ArtifactStep, MediaKind } from "../data/shapes";
import {
  added,
  idsAfter,
  kindOf,
  measured,
  moved,
  newIds,
  rememberAmounts,
  stepped,
  type Amounts,
  type StepKind,
  type StepsChange,
} from "../data/steps";
import { IconButton } from "../shell/Button";
import { ChevronDownIcon, ChevronUpIcon, CloseIcon, EditIcon } from "../shell/icons";
import { Switch } from "./CoachParts";
import { MEDIA_ICONS, MEDIA_KINDS, MediaBox, StepMediaView } from "./StepMedia";

const { limits } = config["content/artifact_editing.json"];
/** Two buttons for three kinds: pressing the one that is on measures nothing. */
const MEASURES = ["counted", "timed"] as const;

/** How the steps are measured: by count, by time, or not. */
function MeasurePicker({ kind, onChange }: { kind: StepKind; onChange: (kind: StepKind) => void }) {
  return (
    <div className="segments" role="group" aria-label={text("artifact.measure.label")}>
      {MEASURES.map((one) => (
        <button
          key={one}
          type="button"
          className="segment"
          aria-pressed={kind === one}
          onClick={() => onChange(kind === one ? "unmeasured" : one)}
        >
          {text(`artifact.measure.${one}`)}
        </button>
      ))}
    </div>
  );
}

/**
 * How the steps are measured, what is said about that (children), and the steps in their order, each to rename, measure, move and remove, and a line to add one.
 */
export function StepsEditor(props: {
  steps: ArtifactStep[];
  onChange: (change: StepsChange) => void;
  /** How steps are measured, where there may be none yet to tell. */
  kind?: StepKind;
  /** How many must stay. */
  minSteps: number;
  /** For a new artifact: whether it is a quiz, which the user says first. Without it, the steps tell, and answers are hidden until asked for. */
  quiz?: { on: boolean; onChange: (on: boolean) => void };
  /** For a saved artifact: asks AI to draw a step, and what it draws now, by the step's index. */
  drawing?: { now: ReadonlyMap<number, MediaKind>; onDraw: (index: number, kind: MediaKind) => void };
  children: ReactNode;
}) {
  const { steps, onChange, kind = kindOf(steps), minSteps, quiz, drawing, children } = props;
  // Which step is which, as they are renamed and moved: the service gives them no ids.
  const [known, setKnown] = useState(() => ({ steps, ids: newIds(steps.length) }));
  let { ids } = known;
  if (known.steps !== steps) {
    ids = idsAfter(known, steps);
    setKnown({ steps, ids });
  }
  const amounts = useRef<Amounts>(new Map());
  const [editing, setEditing] = useState<number | null>(null);
  /** The question just added, which waits for its answer. */
  const [asked, setAsked] = useState<number | null>(null);
  const addField = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState("");
  const [revealed, setRevealed] = useState(false);
  const showAnswers = quiz?.on ?? revealed;
  const asks = quiz?.on ?? steps.some((step) => step.answer);
  const full = steps.length >= limits.max_steps;
  const addLabel = text(quiz?.on ? "artifact.edit.add_question" : "artifact.edit.add");

  const change = (next: StepsChange, nextIds: number[] = ids) => {
    setKnown({ steps: next.steps, ids: nextIds });
    onChange(next);
  };
  const save = (next: ArtifactStep[], nextIds?: number[]) => change({ steps: next, step_kind: kind }, nextIds);
  const replace = (index: number, step: ArtifactStep) => save(steps.map((one, at) => (at === index ? step : one)));
  const move = (from: number, to: number) => save(moved(steps, from, to), moved(ids, from, to));
  const measure = (next: StepKind) => {
    rememberAmounts(amounts.current, ids, steps);
    change(
      measured(
        steps,
        next,
        ids.map((id) => amounts.current.get(id)),
      ),
    );
  };
  const add = () => {
    const name = oneLine(draft);
    if (!name || full) return;
    const [id] = newIds(1);
    change(added(steps, name, kind), [...ids, id]);
    setDraft("");
    // A question needs its answer next.
    if (asks) {
      setEditing(id);
      setAsked(id);
    }
  };

  return (
    <>
      <MeasurePicker kind={kind} onChange={measure} />
      {children}
      <div className="steps">
        {(quiz || asks) && (
          <div className="steps-answers">
            {quiz ? (
              <Switch
                title={text("create_manual.quiz.title")}
                description={text("create_manual.quiz.description")}
                {...quiz}
              />
            ) : (
              <Switch
                title={text("artifact.show_answers.title")}
                description={text("artifact.show_answers.description")}
                on={revealed}
                onChange={setRevealed}
              />
            )}
          </div>
        )}
        <ol className="steps-list">
          {steps.map((step, index) => {
            const id = ids[index];
            const named = { step: step.text };
            const drawn = drawing?.now.get(index);
            return (
              <li key={id} className="steps-item">
                <span className="artifact-step-number">{index + 1}</span>
                {editing === id ? (
                  <StepFields
                    step={step}
                    // One without an answer gives nothing away, and gets one here.
                    asks={quiz?.on ?? (revealed || !step.answer)}
                    atAnswer={asked === id}
                    onDone={(next, byKey) => {
                      setEditing(null);
                      setAsked(null);
                      // On to the next question, with no mouse.
                      if (asked === id && byKey) addField.current?.focus();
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
                    {drawn ? (
                      <MediaBox kind={drawn} label={text(`step_media.drawing_${drawn}`, named)} waiting />
                    ) : (
                      step.media && <StepMediaView media={step.media} step={step.text} />
                    )}
                  </>
                )}
                {kind !== "unmeasured" && (
                  <Stepper step={step} onChange={(amount) => replace(index, { ...step, ...amount })} />
                )}
                <div className="steps-buttons">
                  {editing === id ? (
                    <span />
                  ) : (
                    <IconButton
                      className="steps-button"
                      label={text("artifact.edit.rename", named)}
                      disabled={drawn !== undefined}
                      onClick={() => setEditing(id)}
                    >
                      <EditIcon />
                    </IconButton>
                  )}
                  <IconButton
                    className="steps-button"
                    label={text("artifact.edit.remove", named)}
                    disabled={steps.length <= minSteps || drawn !== undefined}
                    onClick={() =>
                      save(
                        steps.filter((_, at) => at !== index),
                        ids.filter((one) => one !== id),
                      )
                    }
                  >
                    <CloseIcon />
                  </IconButton>
                  {drawing &&
                    MEDIA_KINDS.map((one) => {
                      const Icon = MEDIA_ICONS[one];
                      return (
                        <IconButton
                          key={one}
                          className="steps-button"
                          label={text(`artifact.edit.draw_${one}`, named)}
                          disabled={drawn !== undefined || editing === id}
                          onClick={() => drawing.onDraw(index, one)}
                        >
                          <Icon />
                        </IconButton>
                      );
                    })}
                  <IconButton
                    className="steps-button"
                    label={text("artifact.edit.up", named)}
                    disabled={index === 0}
                    onClick={() => move(index, index - 1)}
                  >
                    <ChevronUpIcon />
                  </IconButton>
                  <IconButton
                    className="steps-button"
                    label={text("artifact.edit.down", named)}
                    disabled={index === steps.length - 1}
                    onClick={() => move(index, index + 1)}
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
            ref={addField}
            className="field"
            aria-label={addLabel}
            placeholder={full ? text("artifact.edit.full") : addLabel}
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
    </>
  );
}

/** A step's words, changed in place: kept by Enter or by leaving them, left as they were by Escape. */
function StepFields(props: {
  step: ArtifactStep;
  asks: boolean;
  /** Whether to start at the answer, as for a question just typed. */
  atAnswer: boolean;
  /** byKey: by Enter or Escape, not by leaving the fields. */
  onDone: (step: ArtifactStep, byKey: boolean) => void;
}) {
  const { step, asks, atAnswer, onDone } = props;
  const [name, setName] = useState(step.text);
  const [answer, setAnswer] = useState(step.answer ?? "");
  // Escape and Enter take the fields away, which some browsers tell as leaving them.
  const done = useRef(false);
  const finish = (next: ArtifactStep, byKey: boolean) => {
    if (done.current) return;
    done.current = true;
    onDone(next, byKey);
  };
  const keep = (byKey: boolean) => {
    const next: ArtifactStep = { ...step, text: oneLine(name) || step.text };
    // A hidden answer stays as it is.
    if (asks) {
      delete next.answer;
      if (oneLine(answer)) next.answer = oneLine(answer);
    }
    finish(next, byKey);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter") keep(true);
    if (event.key === "Escape") finish(step, true);
  };
  return (
    <div
      className="steps-fields"
      onKeyDown={onKeyDown}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) keep(false);
      }}
    >
      <input
        className="field"
        autoFocus={!atAnswer}
        aria-label={text("artifact.edit.name")}
        maxLength={limits.text_max_length}
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      {asks && (
        <input
          className="field"
          autoFocus={atAnswer}
          aria-label={text("artifact.edit.answer")}
          placeholder={text("artifact.edit.answer_placeholder")}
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
