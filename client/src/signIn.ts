import { api } from "./api.ts";
import type { SignIn } from "./answers.ts";

/** A trial without an Eternaltwin server only has passwords. */
export const hasEternaltwin = import.meta.env.VITE_PASSWORD_ONLY !== "1";

/** Leaves for Eternaltwin, which brings the player back signed in. */
export async function goSignIn(sponsor = "") {
  const { url } = await api<SignIn>("POST", "/api/auth/start", sponsor ? { sponsor } : {});
  location.assign(url);
}
