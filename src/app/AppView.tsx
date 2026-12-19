// What the app shows for a state, the same in live and replay mode. It fills its
// frame: the browser window live, a recorded device's size in replay. The layout
// follows the frame's width (see src/styles/app.css).

import type { JSX } from "react";
import { LicensesSheet } from "../screens/LicensesSheet";
import { PlaceholderScreen } from "../screens/PlaceholderScreen";
import { ThemePicker } from "../screens/ThemePicker";
import { WelcomeScreen } from "../screens/WelcomeScreen";
import { Header } from "../shell/Header";
import { Toast } from "../shell/Toast";
import { UserMenu } from "../shell/UserMenu";
import { themeClass } from "../theme/themeCss";
import { themeById } from "../theme/themes";
import { useApp } from "./AppContext";
import { FULL_SCREENS, START_SCREEN } from "./state";

/** The screens drawn under the header, by telemetry screen name. Others show as a placeholder. */
const SCREENS: Record<string, () => JSX.Element> = {
  login: WelcomeScreen,
};

export function AppView() {
  const { state, mode } = useApp();
  // A screen over another, such as settings, keeps the one it was opened from under it.
  const base = FULL_SCREENS.includes(state.screen.screen) ? (state.previousScreen ?? START_SCREEN) : state.screen;
  const Screen = SCREENS[base.screen] ?? PlaceholderScreen;
  return (
    <div className="app-frame">
      <div className={`app ${themeClass(themeById(state.themeId))}`} inert={mode === "replay"}>
        <Header />
        <main className="screen" key={base.screen}>
          <div className="screen-content">
            <Screen />
          </div>
        </main>
        <ThemePicker />
        <UserMenu />
        <LicensesSheet />
        <Toast />
      </div>
    </div>
  );
}
