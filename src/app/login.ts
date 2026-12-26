// The login a tab keeps: the service's token and the user it was given for, since the
// token itself says nothing. It is in sessionStorage, so a refresh stays the same user
// and two tabs can be two users.

import { z } from "zod";
import { config } from "../core/config";

const LoginSchema = z.object({
  token: z.string().min(1),
  user: z.object({ id: z.string(), name: z.string() }),
  /** The settings last seen, to show until the service answers with the ones it has. */
  settings: z.object({ theme: z.string(), voice_id: z.string() }),
});

export type Login = z.infer<typeof LoginSchema>;

const key = config["system/shell.json"].login_storage_key;

export function storedLogin(): Login | null {
  try {
    const parsed = LoginSchema.safeParse(JSON.parse(sessionStorage.getItem(key) ?? "null"));
    return parsed.success ? parsed.data : null;
  } catch {
    return null; // blocked storage, or not JSON
  }
}

export function storeLogin(login: Login | null): void {
  try {
    if (login) sessionStorage.setItem(key, JSON.stringify(login));
    else sessionStorage.removeItem(key);
  } catch {
    // Blocked storage only loses the login on refresh.
  }
}
