import { useEffect, useState } from "react";
import { useApp } from "../app/AppContext";
import { text } from "../core/text";
import { useData } from "../data/data";
import { Button, IconButton } from "../shell/Button";
import { PlayIcon, StopIcon } from "../shell/icons";
import { ModalWindow } from "../shell/ModalWindow";
import { themeClass } from "../theme/themeCss";
import { allThemes } from "../theme/themes";
import { DataStatus } from "./DataStatus";

/** The settings screen, in the picked theme: the theme, and for a logged-in user the coach's voice. A tap applies at once. */
export function SettingsWindow() {
  const { state, actions } = useApp();
  return (
    <ModalWindow open={state.screen.screen === "settings"} title={text("settings.title")} onClose={actions.back}>
      <ThemePicker />
      {state.userId !== null && <VoicePicker />}
      <Button className="settings-done" onClick={actions.back}>
        {text("settings.done")}
      </Button>
      <DeleteUser />
    </ModalWindow>
  );
}

/** Deletes the logged-in user, after asking. */
function DeleteUser() {
  const { state, actions } = useApp();
  const { userId, userName, deletingUser } = state;
  // A replay does not know the name.
  if (userId === null || userName === null) return null;
  return (
    <Button
      variant="danger"
      className="settings-delete-user"
      disabled={deletingUser}
      onClick={() => actions.askDelete({ kind: "user", id: userId, title: userName })}
    >
      {deletingUser ? text("settings.delete_user_busy") : text("settings.delete_user", { name: userName })}
    </Button>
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
