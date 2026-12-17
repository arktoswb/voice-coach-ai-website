import { useRef, type ReactNode } from "react";
import { Button } from "./Button";
import { useModal } from "./useModal";
import { usePresence } from "./usePresence";

export interface DialogAction {
  label: string;
  variant?: "primary" | "cancel" | "danger";
  onClick: () => void;
}

/** A small centered dialog to confirm or acknowledge: a title, a message and its buttons. */
export function Dialog({
  open,
  title,
  message,
  actions,
  onClose,
}: {
  open: boolean;
  title: string;
  message?: ReactNode;
  actions: DialogAction[];
  onClose: () => void;
}) {
  const mounted = usePresence(open);
  const ref = useRef<HTMLDivElement>(null);
  useModal(ref, open, onClose);
  if (!mounted) return null;
  return (
    <div className={`overlay dialog-overlay${open ? " overlay--open" : ""}`}>
      <div className="backdrop backdrop--50" onClick={onClose} />
      <div ref={ref} className="dialog" role="alertdialog" aria-modal="true" aria-label={title}>
        <h2 className="dialog-title">{title}</h2>
        {message !== undefined && <div className="dialog-message">{message}</div>}
        <div className="dialog-actions">
          {actions.map((action) => (
            <Button key={action.label} variant={action.variant ?? "primary"} onClick={action.onClick}>
              {action.label}
            </Button>
          ))}
        </div>
      </div>
    </div>
  );
}
