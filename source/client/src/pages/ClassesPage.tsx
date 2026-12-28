import { schoolName } from "@naturalchimie/common/names.ts";
import type { FormEvent } from "react";
import { APPLICATION_COST, CREATION_COST, MAX_MEMBERS, MIN_MEMBERS, MAX_CLASS_NAME, MIN_CLASS_NAME } from "@naturalchimie/common/classRules.ts";
import { api, useApi } from "../core/api.ts";
import type { ClassList, Me } from "../core/answers.ts";
import { RaceBanner } from "../components/classes.tsx";
import { t, T, told } from "../core/i18n.tsx";
import { useAction, Failure, LoadingPage } from "../core/requests.tsx";
import { Link, navigate } from "../core/router.tsx";

/** List of classes, with the pending application and the creation of a class. */
export function ClassesPage({ me, refresh }: { me: Me; refresh: () => Promise<void> }) {
  const { data, error: loadError, reload } = useApi<ClassList>("/api/classes");
  const { run, busy, error } = useAction();
  if (!data) return <LoadingPage error={loadError} />;
  const { application, classes, creationBlocked, race } = data;

  const create = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = new FormData(event.currentTarget).get("name");
    void run(async () => {
      await api("POST", "/api/classes", { name });
      await refresh();
      navigate("/classe");
    });
  };
  const close = () =>
    run(async () => {
      await api("DELETE", "/api/classes/application");
      await Promise.all([reload(), refresh()]);
    });

  return (
    <section className="page">
      <h1>{t("classes.allClasses")}</h1>
      <p>{t("classes.intro", { min: MIN_MEMBERS, max: MAX_MEMBERS })}</p>
      <RaceBanner race={race} />
      {application && (
        <div className="panel">
          <p>
            {application.refused
              ? application.name ? <T id="classes.applicationRefused" values={{ name: application.name }} /> : t("classes.applicationGone")
              : <T id="classes.applicationPending" values={{ name: application.name }} />}
          </p>
          <button disabled={busy} onClick={close}>{t(application.refused ? "classes.closeApplication" : "classes.cancelApplication", { cost: APPLICATION_COST })}</button>
        </div>
      )}
      <Failure text={error} />
      {classes.length === 0 ? <p>{t("classes.noClass")}</p> : (
        <table className="class-list">
          <thead><tr><th>{t("common.class")}</th><th>{t("common.school")}</th><th>{t("classes.columnGrade")}</th><th>{t("classes.members")}</th><th>{t("classes.recruitment")}</th></tr></thead>
          <tbody>
            {classes.map((c) => (
              <tr key={c.id}>
                <td><Link href={`/classes/${c.id}`}>{c.name}</Link></td>
                <td><span className={`school-mark school-${c.school}`} aria-hidden="true" /> {told(schoolName(c.school))}</td>
                <td>{c.grade}</td>
                <td>{c.members}</td>
                <td>{t(c.open ? "classes.open" : "classes.closed")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {!me.schoolClass && (
        <>
          <h2>{t("classes.createTitle")}</h2>
          {creationBlocked ? <p className="hint">{creationBlocked}</p> : (
            <form className="form" onSubmit={create}>
              <label>
                {t("classes.className")}
                <input name="name" required minLength={MIN_CLASS_NAME} maxLength={MAX_CLASS_NAME} />
                <small>{t("classes.classNameRule", { min: MIN_CLASS_NAME, max: MAX_CLASS_NAME })}</small>
              </label>
              <button className="primary" disabled={busy}>{t("classes.create", { cost: CREATION_COST })}</button>
            </form>
          )}
        </>
      )}
    </section>
  );
}
