// What the pages of a coach session share: setting it up, the live coach and its end.

import type { ReactNode } from "react";
import { text } from "../core/text";

const FLOW = ["setup", "coach", "log"] as const;

/** Where the user is on the way through a session. */
export function FlowSteps({ at }: { at: (typeof FLOW)[number] }) {
  const current = FLOW.indexOf(at);
  return (
    <ol className="flow" aria-label={text("flow.label")}>
      {FLOW.map((step, index) => (
        <li
          key={step}
          className={`flow-step${index === current ? " flow-step--now" : index < current ? " flow-step--done" : ""}`}
          aria-current={index === current ? "step" : undefined}
        >
          <span className="flow-number">{index + 1}</span>
          {text(`flow.${step}`)}
        </li>
      ))}
    </ol>
  );
}

/** A setting with what it does, on or off. */
export function Switch(props: {
  title: string;
  description: string;
  on: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}) {
  const { title, description, on, disabled = false, onChange } = props;
  return (
    <button
      type="button"
      role="switch"
      className="switch-row"
      aria-checked={on}
      disabled={disabled}
      onClick={() => onChange(!on)}
    >
      <span className="switch-text">
        <span className="switch-title">{title}</span>
        <span className="switch-description">{description}</span>
      </span>
      <span className="switch" aria-hidden="true" />
    </button>
  );
}

/** A few numbers side by side: each a value and what it counts. */
export function Summary({ items }: { items: [value: string, label: string][] }) {
  return (
    <dl className="summary">
      {items.map(([value, label]) => (
        <div key={label} className="summary-item">
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The page's main buttons, at the bottom of the window however long the page is. */
export function Footer({ children }: { children: ReactNode }) {
  return <div className="coach-footer">{children}</div>;
}
