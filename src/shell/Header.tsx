import { useApp } from "../app/AppContext";
import { text } from "../core/text";
import { IconButton } from "./Button";
import { MenuIcon } from "./icons";

/** The bar over every screen: the title and the menu button. Where each sits depends on the width. */
export function Header() {
  const { actions } = useApp();
  return (
    <header className="header">
      <h1 className="header-title">{text("app_title")}</h1>
      <IconButton
        label={text("header.open_menu")}
        className="header-menu"
        onClick={() => actions.openOverlay("user_menu")}
      >
        <MenuIcon />
      </IconButton>
      <span className="header-spacer" aria-hidden="true" />
    </header>
  );
}
