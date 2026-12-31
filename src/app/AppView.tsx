// What the app shows for a state, the same in live and replay mode. It fills its
// frame: the browser window live, a recorded device's size in replay. The layout
// follows the frame's width (see src/styles/app.css).

import type { JSX } from "react";
import { ArtifactListScreen } from "../screens/ArtifactListScreen";
import { ArtifactScreen } from "../screens/ArtifactScreen";
import { CreateManualScreen } from "../screens/CreateManualScreen";
import { CreateScreen } from "../screens/CreateScreen";
import { DeleteDialog } from "../screens/DeleteDialog";
import { FeedbackWindow } from "../screens/FeedbackWindow";
import { LicensesWindow } from "../screens/LicensesWindow";
import { LogEntryWindow } from "../screens/LogEntryWindow";
import { LoginScreen } from "../screens/LoginScreen";
import { PlaceholderScreen } from "../screens/PlaceholderScreen";
import { PlayerScreen } from "../screens/PlayerScreen";
import { SessionDoneScreen } from "../screens/SessionDoneScreen";
import { SessionLogScreen } from "../screens/SessionLogScreen";
import { SettingsWindow } from "../screens/SettingsWindow";
import { Header } from "../shell/Header";
import { Toast } from "../shell/Toast";
import { UserMenu } from "../shell/UserMenu";
import { themeClass } from "../theme/themeCss";
import { themeById } from "../theme/themes";
import { useApp } from "./AppContext";
import { baseScreen, type ScreenState } from "./state";

/**
 * The screens drawn under the header, by telemetry screen name. Others show as a
 * placeholder. Replay takes names from records, so only own keys count: a name such as
 * constructor is a screen this version does not draw, not a property of every object.
 * Each gets the screen it draws, which is not state.screen while a full screen is over it.
 */
const SCREENS: Record<string, (props: { screen: ScreenState }) => JSX.Element> = {
  login: LoginScreen,
  artifact_list: ArtifactListScreen,
  artifact: ArtifactScreen,
  create: CreateScreen,
  create_manual: CreateManualScreen,
  player: PlayerScreen,
  session_done: SessionDoneScreen,
  session_log: SessionLogScreen,
};

export function AppView() {
  const { state, mode } = useApp();
  // A screen over another, such as settings, keeps the one it was opened from under it.
  const base = baseScreen(state);
  const Screen = Object.hasOwn(SCREENS, base.screen) ? SCREENS[base.screen] : PlaceholderScreen;
  return (
    <div className="app-frame">
      <div className={`app ${themeClass(themeById(state.themeId))}`} inert={mode === "replay"}>
        <Header />
        <main className="screen" key={base.screen}>
          <div className="screen-content">
            <Screen screen={base} />
          </div>
        </main>
        <SettingsWindow />
        <FeedbackWindow kind="feature_request" />
        <FeedbackWindow kind="contact_message" />
        <UserMenu />
        <LicensesWindow />
        <LogEntryWindow />
        <DeleteDialog />
        <Toast />
      </div>
    </div>
  );
}
