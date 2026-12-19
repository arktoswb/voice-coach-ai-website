import { useEffect, type RefObject } from "react";
import { useApp } from "../app/AppContext";

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';

// A modal surface: Escape closes it, focus moves into it on open and back on close.
// Not in replay, where the viewer's focus belongs to the replay controls.
export function useModal(ref: RefObject<HTMLElement | null>, open: boolean, onClose: () => void): void {
  const { mode } = useApp();
  useEffect(() => {
    if (!open || mode === "replay") return;
    const previous = document.activeElement as HTMLElement | null;
    const container = ref.current;
    (container?.querySelector<HTMLElement>(FOCUSABLE) ?? container)?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      previous?.focus?.();
    };
  }, [open, mode, ref, onClose]);
}
