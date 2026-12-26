import { useState, type FormEvent } from "react";
import { useApp } from "../app/AppContext";
import { text } from "../core/text";
import { useData } from "../data/data";
import { Button } from "../shell/Button";
import { DataStatus } from "./DataStatus";

/** The login gate: pick a user, or type a name to register. A user is only a name, with no password. */
export function LoginScreen() {
  const { actions } = useApp();
  const users = useData("login_users");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  const run = async (enter: () => Promise<void>) => {
    setBusy(true);
    await enter();
    setBusy(false);
  };
  const register = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim() && !busy) void run(() => actions.register(name));
  };

  return (
    <div className="login">
      <div className="login-brand">
        <h2 className="login-title">{text("app_title")}</h2>
        <p className="login-tagline">{text("login.tagline")}</p>
      </div>
      <DataStatus data={users} />
      {users.status === "ready" && users.value.length === 0 && (
        <p className="card-text card-text--dim">{text("login.no_users")}</p>
      )}
      {users.status === "ready" && users.value.length > 0 && (
        <>
          <h3 className="login-label" id="login-users">
            {text("login.pick_user")}
          </h3>
          <ul className="login-users" aria-labelledby="login-users">
            {users.value.map((user) => (
              <li key={user.id}>
                <button
                  type="button"
                  className="login-user"
                  disabled={busy}
                  onClick={() => void run(() => actions.login(user.id))}
                >
                  {user.name}
                </button>
              </li>
            ))}
          </ul>
          <p className="login-divider">{text("login.or")}</p>
        </>
      )}
      <form className="login-form" onSubmit={register}>
        <label className="login-label" htmlFor="login-name">
          {text("login.new_user")}
        </label>
        <input
          id="login-name"
          className="field"
          value={name}
          autoComplete="off"
          onChange={(event) => setName(event.target.value)}
        />
        <Button type="submit" className="login-submit" disabled={busy || !name.trim()}>
          {text("login.register")}
        </Button>
      </form>
    </div>
  );
}
