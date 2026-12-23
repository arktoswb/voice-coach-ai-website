import { useApp } from "../app/AppContext";
import { text } from "../core/text";
import { Button } from "../shell/Button";
import { ModalWindow } from "../shell/ModalWindow";
import { themeClass } from "../theme/themeCss";
import { allThemes } from "../theme/themes";

/**
 * The settings screen's theme picker, in the picked theme: one row per theme, each
 * previewing its own theme by wearing its class. A tap applies the theme at once.
 */
export function ThemePicker() {
  const { state, actions } = useApp();
  return (
    <ModalWindow open={state.screen.screen === "settings"} title={text("theme_picker.title")} onClose={actions.back}>
      <div className="theme-picker-list" role="radiogroup" aria-label={text("theme_picker.title")}>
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
      <Button className="theme-picker-done" onClick={actions.back}>
        {text("theme_picker.done")}
      </Button>
    </ModalWindow>
  );
}
