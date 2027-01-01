import { useEffect, useState } from "react";
import { useApp } from "../app/AppContext";
import { text } from "../core/text";
import { useData } from "../data/data";
import { Button, IconButton } from "../shell/Button";
import { MenuButton } from "../shell/Header";
import { PlayIcon, StopIcon } from "../shell/icons";
import { ModalWindow } from "../shell/ModalWindow";
import { themeClass } from "../theme/themeCss";
import { allThemes } from "../theme/themes";
import { DataStatus } from "./DataStatus";

/** The settings in a panel on the left, for an app wide enough to keep them next to its screen. It has the menu button, so there is no header. */
export function SettingsPanel() {
  return (
    <aside className="side-panel settings-panel" aria-label={text("settings.title")}>
      <div className="side-panel-head">
        <MenuButton />
        <h2 className="side-panel-title">{text("settings.title")}</h2>
      </div>
      <Settings />
    </aside>
  );
}

/** The settings screen, a window over the one it was opened from. */
export function SettingsWindow() {
  const { state, actions } = useApp();
  return (
    <ModalWindow open={state.screen.screen === "settings"} title={text("settings.title")} onClose={actions.back}>
      <Settings />
      <Button className="settings-done" onClick={actions.back}>
        {text("settings.done")}
      </Button>
    </ModalWindow>
  );
}

/** In the picked theme: the theme, and for a logged-in user the coach's voice. A tap applies at once. */
function Settings() {
  const { state } = useApp();
  return (
    <>
      <ThemePicker />
      {state.userId !== null && <VoicePicker />}
    </>
  );
}

/** One row per theme, each previewing its own theme by wearing its class. */
function ThemePicker() {
  const { state, actions } = useApp();
  return (
    <>
      <h3 className="settings-label">{text("settings.theme")}</h3>
      <div className="theme-picker-list" role="radiogroup" aria-label={text("settings.theme")}>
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
    </>
  );
}

/** One row per voice of the service, each with a button that plays a sample of it. */
function VoicePicker() {
  const { state, actions } = useApp();
  const voices = useData("voices");
  const [playing, setPlaying] = useState<{ voiceId: string } | null>(null);
  useEffect(() => actions.stopPreview, [actions]);

  const preview = async (voiceId: string) => {
    const sample = { voiceId };
    setPlaying(sample);
    await actions.previewVoice(voiceId);
    // Unless another sample took its place.
    setPlaying((now) => (now === sample ? null : now));
  };

  return (
    <>
      <h3 className="settings-label">{text("settings.voice")}</h3>
      <DataStatus data={voices} />
      {voices.status === "ready" && (
        <div className="voice-picker-list" role="radiogroup" aria-label={text("settings.voice")}>
          {voices.value.voices.map((voice) => {
            const selected = voice.id === state.voiceId;
            const isPlaying = playing?.voiceId === voice.id;
            return (
              <div key={voice.id} className={`voice-picker-row${selected ? " voice-picker-row--selected" : ""}`}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className="voice-picker-name"
                  onClick={() => {
                    if (!selected) actions.setVoice(voice.id);
                  }}
                >
                  {voice.name}
                </button>
                <IconButton
                  label={text(isPlaying ? "settings.stop_preview" : "settings.preview", { voice: voice.name })}
                  onClick={() => (isPlaying ? actions.stopPreview() : void preview(voice.id))}
                >
                  {isPlaying ? <StopIcon /> : <PlayIcon />}
                </IconButton>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
