import { useApp } from "../app/AppContext";
import { text } from "../core/text";
import { IconButton } from "./Button";
import { MenuIcon } from "./icons";

/** The bar over every screen: the menu button, then the title. The title is centered when narrow. */
export function Header() {
  const { actions } = useApp();
  return (
    <header className="header">
      <IconButton
        label={text("header.open_menu")}
        className="header-menu"
        onClick={() => actions.openOverlay("user_menu")}
      >
        <MenuIcon />
      </IconButton>
      <h1 className="header-title">{text("app_title")}</h1>
      <span className="header-spacer" aria-hidden="true" />
    </header>
  );
}
