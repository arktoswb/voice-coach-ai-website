// What the app shows for a state, the same in live and replay mode. It fills its
// frame: the browser window live, a recorded device's size in replay. The layout
// follows the frame's width (see src/styles/app.css).

import type { JSX } from "react";
import { LicensesWindow } from "../screens/LicensesWindow";
import { PlaceholderScreen } from "../screens/PlaceholderScreen";
import { ThemePicker } from "../screens/ThemePicker";
import { WelcomeScreen } from "../screens/WelcomeScreen";
import { Header } from "../shell/Header";
import { Toast } from "../shell/Toast";
import { UserMenu } from "../shell/UserMenu";
import { themeClass } from "../theme/themeCss";
import { themeById } from "../theme/themes";
import { useApp } from "./AppContext";
import { FULL_SCREENS, START_SCREEN, type ScreenState } from "./state";

/**
 * The screens drawn under the header, by telemetry screen name. Others show as a
 * placeholder. Replay takes names from records, so only own keys count: a name such as
 * constructor is a screen this version does not draw, not a property of every object.
 * Each gets the screen it draws, which is not state.screen while a full screen is over it.
 */
const SCREENS: Record<string, (props: { screen: ScreenState }) => JSX.Element> = {
  login: WelcomeScreen,
};

export function AppView() {
  const { state, mode } = useApp();
  // A screen over another, such as settings, keeps the one it was opened from under it.
  const base = FULL_SCREENS.includes(state.screen.screen) ? (state.previousScreen ?? START_SCREEN) : state.screen;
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
        <ThemePicker />
        <UserMenu />
        <LicensesWindow />
        <Toast />
      </div>
    </div>
  );
}
