/** What every page does with the server: wait for data, run an action, say what went wrong. */
import { useState, type ReactNode } from "react";
import { api, messageOf } from "./api.ts";
import { t } from "./i18n.tsx";

/** `run` resolves to true when the action worked. Otherwise `error` tells the player why. */
export function useAction() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try {
      await action();
      return true;
    } catch (e) {
      setError(messageOf(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { run, busy, error, setError };
}

export type Act = (method: "POST" | "DELETE", url: string, body?: object) => Promise<boolean>;
/** For actions whose answer does not matter: `after` reads again what they may have changed. */
export function useAct(after: () => Promise<unknown>) {
  const { run, ...state } = useAction();
  const act: Act = (method, url, body) =>
    run(async () => {
      await api(method, url, body);
      await after();
    });
  return { act, ...state };
}

export const Failure = ({ text }: { text: string }) => (text ? <p role="alert" className="error">{text}</p> : null);

/** Shown until the data is there, or in its place when it cannot be read. */
export const Loading = ({ error }: { error: string }) => <p role={error ? "alert" : undefined}>{error || t("common.loading")}</p>;
export const LoadingPage = ({ error, children }: { error: string; children?: ReactNode }) => <section className="page"><Loading error={error} />{children}</section>;
