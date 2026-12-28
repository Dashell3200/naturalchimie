import { schoolName } from "@naturalchimie/common/names.ts";
import type { FormEvent } from "react";
import { MIN_ADMIN_REPUTATION } from "@naturalchimie/common/limits.ts";
import type { School } from "@naturalchimie/common/schools.ts";
import { useApi } from "../core/api.ts";
import type { AdminView } from "../core/answers.ts";
import { byName, t, told } from "../core/i18n.tsx";
import { useAct, Failure, LoadingPage } from "../core/requests.tsx";

/** To try the game at home without waiting or counting. */
export function AdminPage({ refresh }: { refresh: () => Promise<void> }) {
  const { data, error: loadError, reload } = useApi<AdminView>("/api/admin");
  const { act, busy, error } = useAct(async () => { await Promise.all([reload(), refresh()]); });
  if (!data) return <LoadingPage error={loadError} />;

  /** Sends the form fields; numbers stay numbers. */
  const send = (url: string, numbers: string[] = []) => (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const values = Object.fromEntries([...new FormData(event.currentTarget)].map(([k, v]) => [k, numbers.includes(k) ? Number(v) : v]));
    void act("POST", url, values);
  };
  return (
    <section className="page">
      <h1>{t("common.adminMode")}</h1>
      <p>{t("staff.adminIntro")}</p>
      <Failure text={error} />
      <p><button className="primary" disabled={busy} onClick={() => act("POST", "/api/admin", { on: !data.on })}>{data.on ? t("staff.adminOff") : t("staff.adminOn")}</button></p>
      {data.on && (
        <>
          <form className="tools" onSubmit={send("/api/admin/grade", ["grade"])}>
            <label>{t("staff.level")}{" "}<input key={data.grade} name="grade" type="number" min={0} max={data.maxGrade} defaultValue={data.grade} required /></label>
            <button disabled={busy}>{t("staff.changeLevel")}</button>
          </form>
          <form className="tools" onSubmit={send("/api/admin/place")}>
            <label>{t("common.place")}{" "}
              <select key={data.place} name="place" defaultValue={data.place}>{data.places.toSorted(byName).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
            </label>
            <button disabled={busy}>{t("staff.goThere")}</button>
          </form>
          {(Object.entries(data.reputations) as [School, number][]).map(([id, points]) => (
            <form key={id} className="tools" onSubmit={send("/api/admin/reputation", ["points"])}>
              <input type="hidden" name="school" value={id} />
              <label>{t("staff.reputation", { school: told(schoolName(id)) })}{" "}<input key={points} name="points" type="number" min={MIN_ADMIN_REPUTATION} max={data.maxReputation} defaultValue={points} required /></label>
              <button disabled={busy}>{t("staff.change")}</button>
            </form>
          ))}
          <p className="tools">
            <button disabled={busy} onClick={() => act("POST", "/api/admin/recipes")}>{t("staff.learnRecipes")}</button>
            <button disabled={busy} onClick={() => act("POST", "/api/admin/quest")}>{t("staff.fillQuest")}</button>
          </p>
          <p className="hint">{t("staff.adminOffHint")}</p>
        </>
      )}
    </section>
  );
}
