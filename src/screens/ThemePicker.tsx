import { useRef } from "react";
import { useApp } from "../app/AppContext";
import { text } from "../core/text";
import { useModal } from "../shell/useModal";
import { usePresence } from "../shell/usePresence";
import { themeClass } from "../theme/themeCss";
import { allThemes } from "../theme/themes";

/**
 * The settings screen's theme picker, in the picked theme: one row per theme, each
 * previewing its own theme by wearing its class. A tap applies the theme at once;
 * Done, Escape or a click outside closes it. A centered panel on a desktop, a full
 * screen when narrow.
 */
export function ThemePicker() {
  const { state, actions } = useApp();
  const open = state.screen.screen === "settings";
  const mounted = usePresence(open);
  const ref = useRef<HTMLDivElement>(null);
  useModal(ref, open, actions.back);
  if (!mounted) return null;

  return (
    <div className={`overlay theme-picker-overlay${open ? " overlay--open" : ""}`}>
      <div className="backdrop backdrop--50" onClick={actions.back} />
      <div ref={ref} className="theme-picker" role="dialog" aria-modal="true" aria-label={text("theme_picker.title")}>
        <div className="theme-picker-content">
          <h2 className="theme-picker-title">{text("theme_picker.title")}</h2>
          <div className="theme-picker-list" role="radiogroup">
            {allThemes.map((theme) => {
              const selected = theme.id === state.themeId;
              return (
                <button
                  key={theme.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={`theme-picker-row ${themeClass(theme)}${selected ? " theme-picker-row--selected" : ""}`}
                  onClick={() => {
                    if (!selected) actions.setTheme(theme.id);
                  }}
                >
                  {theme.name}
                </button>
              );
            })}
          </div>
          <button type="button" className="theme-picker-done" onClick={actions.back}>
            {text("theme_picker.done")}
          </button>
        </div>
      </div>
    </div>
  );
}
