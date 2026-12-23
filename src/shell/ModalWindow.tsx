import { useRef, type ReactNode } from "react";
import { text } from "../core/text";
import { IconButton } from "./Button";
import { CloseIcon } from "./icons";
import { useModal } from "./useModal";
import { usePresence } from "./usePresence";

/**
 * The window everything opens in over a screen, such as the theme picker and the
 * licenses: a title, a close button and its content. Centered over a dim backdrop on a
 * desktop, a full screen when narrow. Escape or a click outside closes it too.
 */
export function ModalWindow({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const mounted = usePresence(open);
  const ref = useRef<HTMLDivElement>(null);
  useModal(ref, open, onClose);
  if (!mounted) return null;
  return (
    <div className={`overlay window-overlay${open ? " overlay--open" : ""}`}>
      <div className="backdrop" onClick={onClose} />
      <div ref={ref} className="window" role="dialog" aria-modal="true" aria-label={title}>
        <div className="window-header">
          <h2 className="window-title">{title}</h2>
          <IconButton label={text("common.close")} onClick={onClose}>
            <CloseIcon />
          </IconButton>
        </div>
        <div className="window-body">{children}</div>
      </div>
    </div>
  );
}
