import { useApp } from "../app/AppContext";
import { config } from "../core/config";
import { text } from "../core/text";
import { Sheet } from "../shell/Sheet";

/** The third-party notices: each bundled font with its license, from configs/content/fonts.json. */
export function LicensesSheet() {
  const { state, actions } = useApp();
  const fonts = Object.values(config["content/fonts.json"].fonts).filter((font) => font.license);
  return (
    <Sheet open={state.overlay === "licenses"} title={text("licenses.title")} onClose={actions.closeOverlay}>
      <p className="licenses-intro">{text("licenses.intro")}</p>
      {fonts.map((font) => (
        <div key={font.family} className="licenses-item">
          <div className="licenses-name">{font.family}</div>
          <div className="licenses-detail">{font.license!.copyright}</div>
          <div className="licenses-detail">{font.license!.name}</div>
          <a className="licenses-link" href={font.license!.file} target="_blank" rel="noreferrer">
            {text("licenses.open_license")}
          </a>
        </div>
      ))}
    </Sheet>
  );
}
