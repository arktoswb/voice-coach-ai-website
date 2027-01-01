import { useApp } from "../app/AppContext";
import { text } from "../core/text";
import { IconButton } from "./Button";
import { MenuIcon } from "./icons";

/** Opens the user menu: in the header, or in a wide app at the top of the settings panel. */
export function MenuButton() {
  const { actions } = useApp();
  return (
    <IconButton
      label={text("header.open_menu")}
      className="header-menu"
      onClick={() => actions.openOverlay("user_menu")}
    >
      <MenuIcon />
    </IconButton>
  );
}

/**
 * The bar over every screen of an app with no settings panel: the menu button, then the
 * title. The title is centered when narrow.
 */
export function Header() {
  return (
    <header className="header">
      <MenuButton />
      <h1 className="header-title">{text("app_title")}</h1>
      <span className="header-spacer" aria-hidden="true" />
    </header>
  );
}
