import { useRef } from "react";
import { useApp } from "../app/AppContext";
import { isFeedback } from "../app/state";
import { config, feedbackEnabled } from "../core/config";
import { text } from "../core/text";
import { IconButton } from "./Button";
import {
  ClockIcon,
  CloseIcon,
  DocumentIcon,
  IdeaIcon,
  ListIcon,
  LogoutIcon,
  MailIcon,
  ThemeIcon,
  DeleteIcon,
} from "./icons";
import { useModal } from "./useModal";
import { usePresence } from "./usePresence";

type ItemId = (typeof config)["content/user_menu.json"]["items"][number]["id"];

const ICONS: Record<ItemId, () => React.JSX.Element> = {
  artifacts: ListIcon,
  session_log: ClockIcon,
  settings: ThemeIcon,
  feature_request: IdeaIcon,
  contact_message: MailIcon,
  licenses: DocumentIcon,
  logout: LogoutIcon,
  delete_user: DeleteIcon,
};

/**
 * The user menu, opened from the header: a dropdown on a desktop, a full screen when
 * narrow. Its rows come from configs/content/user_menu.json. hasPanel: the settings are in
 * their panel already, so they need no row.
 */
export function UserMenu({ hasPanel }: { hasPanel: boolean }) {
  const { state, actions } = useApp();
  const open = state.overlay === "user_menu";
  const mounted = usePresence(open);
  const ref = useRef<HTMLDivElement>(null);
  useModal(ref, open, actions.closeOverlay);
  if (!mounted) return null;

  const pick = (id: ItemId) => {
    switch (id) {
      case "artifacts":
        actions.navigate({ screen: "artifact_list" });
        break;
      case "session_log":
        actions.navigate({ screen: "session_log" });
        break;
      case "settings":
      case "feature_request":
      case "contact_message":
        actions.navigate({ screen: id });
        break;
      case "licenses":
        actions.openOverlay("licenses");
        break;
      case "logout":
        actions.logout();
        break;
      case "delete_user":
        actions.askDelete({ kind: "user", id: state.userId!, title: state.userName ?? "" });
        break;
    }
  };

  const items = config["content/user_menu.json"].items.filter(
    ({ id, requires_login }) =>
      (!requires_login || state.userId !== null) &&
      (!isFeedback(id) || feedbackEnabled()) &&
      !(id === "settings" && hasPanel),
  );

  return (
    <div className={`overlay user-menu-overlay${open ? " overlay--open" : ""}`}>
      <div className="user-menu-scrim" onClick={actions.closeOverlay} />
      <div ref={ref} className="user-menu" role="dialog" aria-modal="true" aria-label={text("user_menu.title")}>
        <div className="user-menu-header">
          <h2 className="user-menu-title">{text("user_menu.title")}</h2>
          <IconButton label={text("common.close")} onClick={actions.closeOverlay}>
            <CloseIcon />
          </IconButton>
        </div>
        <nav className="user-menu-list">
          {state.userName !== null && (
            <p className="user-menu-user">{text("user_menu.logged_in_as", { name: state.userName })}</p>
          )}
          {items.map((item) => {
            const Icon = ICONS[item.id];
            return (
              <button
                key={item.id}
                type="button"
                className={`user-menu-row${item.id === "delete_user" ? " user-menu-row--danger" : ""}`}
                disabled={item.id === "delete_user" && state.deletingUser}
                onClick={() => pick(item.id)}
              >
                <span className="user-menu-row-icon">
                  <Icon />
                </span>
                <span className="user-menu-row-label">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
