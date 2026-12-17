import { useRef, type ReactNode } from "react";
import { text } from "../core/text";
import { IconButton } from "./Button";
import { CloseIcon } from "./icons";
import { useModal } from "./useModal";
import { usePresence } from "./usePresence";

/** A sheet that slides up over the screen, under the header line, on a dim backdrop. */
export function Sheet({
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
    <div className={`overlay sheet-overlay${open ? " overlay--open" : ""}`}>
      <div className="backdrop backdrop--40" onClick={onClose} />
      <div ref={ref} className="sheet" role="dialog" aria-modal="true" aria-label={title}>
        <div className="sheet-header">
          <h2 className="sheet-title">{title}</h2>
          <IconButton label={text("common.close")} onClick={onClose}>
            <CloseIcon />
          </IconButton>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}
