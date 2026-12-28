import type { ReactNode } from "react";
import { t } from "../core/i18n.tsx";
import { Failure, useAction } from "../core/requests.tsx";
import { goSignIn } from "../core/signIn.ts";

/** For what the player has not let the game do on Eternaltwin: signing in again asks them. */
export function AllowAgain({ children }: { children: ReactNode }) {
  const { run, busy, error } = useAction();
  return (
    <>
      <p className="hint">{children} <button className="link" disabled={busy} onClick={() => run(goSignIn)}>{t("community.signInAgain")}</button></p>
      <Failure text={error} />
    </>
  );
}
