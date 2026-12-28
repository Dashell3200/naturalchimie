import type { FormEvent } from "react";
import { MAX_USERNAME } from "@naturalchimie/common/limits.ts";
import { api } from "../core/api.ts";
import { t, T } from "../core/i18n.tsx";
import { useAction, Failure } from "../core/requests.tsx";

export function Account({ onDeleted }: { onDeleted: () => void }) {
  const { run, error } = useAction();

  const remove = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const username = new FormData(event.currentTarget).get("username");
    if (!confirm(t("account.deleteConfirm"))) return;
    await run(async () => {
      await api("DELETE", "/api/me", { username });
      onDeleted();
    });
  };

  return (
    <section className="page">
      <h1>{t("account.title")}</h1>
      <h2>{t("account.myData")}</h2>
      <p><T id="account.download" values={{ link: (inside) => <a href="/api/me/export" download>{inside}</a> }} /></p>
      <h2>{t("account.deleteAccount")}</h2>
      <p>{t("account.deleteWarning")} {t("account.deleteKeeps")}</p>
      <form className="form" onSubmit={remove}>
        <label>
          {t("account.deleteName")}
          <input name="username" required maxLength={MAX_USERNAME} autoComplete="off" />
        </label>
        <Failure text={error} />
        <button className="danger">{t("account.deleteAccount")}</button>
      </form>
    </section>
  );
}
