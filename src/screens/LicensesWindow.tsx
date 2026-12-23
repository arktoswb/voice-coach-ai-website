import { useApp } from "../app/AppContext";
import { config } from "../core/config";
import { text } from "../core/text";
import { ModalWindow } from "../shell/ModalWindow";
import { allThemes } from "../theme/themes";

/** The third-party notices: each bundled font, the themes that use it and its license, from configs/content/fonts.json. */
export function LicensesWindow() {
  const { state, actions } = useApp();
  const fonts = Object.entries(config["content/fonts.json"].fonts).filter(([, font]) => font.license);
  return (
    <ModalWindow open={state.overlay === "licenses"} title={text("licenses.title")} onClose={actions.closeOverlay}>
      <p className="licenses-intro">{text("licenses.intro")}</p>
      {fonts.map(([id, font]) => {
        const users = allThemes.filter((theme) => theme.font === id).map((theme) => theme.name);
        return (
          <div key={id} className="licenses-item">
            <h3 className="licenses-name">{text("licenses.font", { name: font.family ?? id })}</h3>
            {users.length > 0 && (
              <p className="licenses-detail">{text("licenses.used_by", { themes: users.join(", ") })}</p>
            )}
            <p className="licenses-detail">{text("licenses.license", { name: font.license!.name })}</p>
            <p className="licenses-detail">{font.license!.copyright}</p>
            <a className="licenses-link" href={font.license!.file} target="_blank" rel="noreferrer">
              {text("licenses.open_license")}
            </a>
          </div>
        );
      })}
    </ModalWindow>
  );
}
