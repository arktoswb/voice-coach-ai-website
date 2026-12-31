import { useEffect, type RefObject } from "react";
import { useApp } from "../app/AppContext";

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';

// The open modals, the last on top. Only the top one takes Escape and keeps focus.
const openModals: HTMLElement[] = [];

/** Whether an element shows: no ancestor up to the modal is hidden, as a desktop hides the menu's close button. */
function shows(element: HTMLElement, container: HTMLElement): boolean {
  for (let node: HTMLElement | null = element; node && node !== container.parentElement; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (style.display === "none" || style.visibility === "hidden") return false;
  }
  return true;
}

function controlsIn(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((element) => shows(element, container));
}

// A modal surface: Escape closes it. On open, focus moves to its chosen control, else to
// the one marked data-focus-first, else to the first that shows; it stays inside while the modal is open, and goes back on close.
// Not in replay, where the viewer's focus belongs to the replay controls. Opening never
// scrolls: scrolling to a surface that is still moving in would make the app jump.
export function useModal(ref: RefObject<HTMLElement | null>, open: boolean, onClose: () => void): void {
  const { mode } = useApp();
  useEffect(() => {
    const container = ref.current;
    if (!open || mode === "replay" || !container) return;
    const previous = document.activeElement as HTMLElement | null;
    openModals.push(container);
    const controls = controlsIn(container);
    // A list of choices opens on the chosen one, such as the theme in use.
    const chosen = controls.find((control) => control.getAttribute("aria-checked") === "true");
    (chosen ?? controls.find((control) => "focusFirst" in control.dataset) ?? controls[0] ?? container).focus({
      preventScroll: true,
    });

    const onKey = (event: KeyboardEvent) => {
      if (openModals.at(-1) !== container) return;
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      } else if (event.key === "Tab") {
        // The browser moves focus between controls inside; this wraps it at the ends
        // and brings it back from anywhere outside.
        const inside = controlsIn(container);
        if (inside.length === 0) {
          event.preventDefault();
          container.focus({ preventScroll: true });
          return;
        }
        const first = inside[0];
        const last = inside[inside.length - 1];
        const at = document.activeElement;
        const outside = !(at instanceof Node && container.contains(at));
        if (outside || (event.shiftKey ? at === first : at === last)) {
          event.preventDefault();
          (event.shiftKey && !outside ? last : first).focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      openModals.splice(openModals.indexOf(container), 1);
      previous?.focus?.({ preventScroll: true });
    };
  }, [open, mode, ref, onClose]);
}
