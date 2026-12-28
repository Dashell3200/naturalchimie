/** Accounts with a password, for development only: a production build does not hold this file. */
import { useState, type FormEvent } from "react";
import { MAX_PASSWORD, MIN_PASSWORD, USERNAME_PATTERN } from "@naturalchimie/common/limits.ts";
import { api } from "../core/api.ts";
import { Failure, useAction } from "../core/requests.tsx";

export default function PasswordForm({ sponsor, onSignedIn }: { sponsor: string; onSignedIn: () => Promise<void> }) {
  const { run, busy, error } = useAction();
  const [isNew, setNew] = useState(true);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    await run(async () => {
      await api("POST", isNew ? "/api/auth/register" : "/api/auth/login", { ...values, ...(isNew && sponsor && { sponsor }) });
      await onSignedIn();
    });
  };

  return (
    <form className="form" onSubmit={submit} lang="en" dir="ltr">
      <h2>Development only</h2>
      <label>Username<input name="username" required pattern={USERNAME_PATTERN.source} autoComplete="username" /></label>
      <label>
        Password
        <input name="password" type="password" required minLength={isNew ? MIN_PASSWORD : undefined} maxLength={MAX_PASSWORD} autoComplete={isNew ? "new-password" : "current-password"} />
      </label>
      <Failure text={error} />
      <button className="primary" disabled={busy}>{isNew ? "Create the account" : "Sign in"}</button>
      <p><button type="button" className="link" onClick={() => setNew(!isNew)}>{isNew ? "I already have an account" : "I need an account"}</button></p>
    </form>
  );
}
