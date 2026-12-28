import type { FormEvent } from "react";
import { MAX_PASSWORD } from "@naturalchimie/common/limits.ts";
import { api } from "../api.ts";
import { t, T } from "../i18n.tsx";
import { useAction, Failure } from "../requests.tsx";

export function Account({ onDeleted }: { onDeleted: () => void }) {
  const { run, error } = useAction();

  const remove = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const password = new FormData(event.currentTarget).get("password");
    if (!confirm(t("account.deleteConfirm"))) return;
    await run(async () => {
      await api("DELETE", "/api/me", { password });
      onDeleted();
    });
  };

  return (
    <section className="page">
      <h1>{t("account.title")}</h1>
      <h2>{t("account.myData")}</h2>
      <p><T id="account.download" values={{ link: (inside) => <a href="/api/me/export" download>{inside}</a> }} /></p>
      <h2>{t("account.deleteAccount")}</h2>
      <p>{t("account.deleteWarning")}</p>
      <form className="form" onSubmit={remove}>
        <label>
          {t("account.password")}
          <input name="password" type="password" required maxLength={MAX_PASSWORD} autoComplete="current-password" />
        </label>
        <Failure text={error} />
        <button className="danger">{t("account.deleteAccount")}</button>
      </form>
    </section>
  );
}
