import { useState } from "react";
import { APPLICATION_COST } from "@naturalchimie/common/classRules.ts";
import { api, useApi } from "../core/api.ts";
import type { Me, PublicClass } from "../core/answers.ts";
import { Avatar } from "../components/Avatar.tsx";
import { profileOf } from "../components/community.tsx";
import { t, T } from "../core/i18n.tsx";
import { useAction, Failure, LoadingPage } from "../core/requests.tsx";
import { Link } from "../core/router.tsx";

/** A class's page, visible to all players. */
export function PublicClassPage({ id, me, refresh }: { id: string; me: Me; refresh: () => Promise<void> }) {
  const { data, error: loadError, reload } = useApi<PublicClass>(`/api/classes/${id}`);
  const { run, busy, error } = useAction();
  const [sent, setSent] = useState(false);
  if (!data) return <LoadingPage error={loadError} />;

  const apply = () =>
    run(async () => {
      await api("POST", `/api/classes/${id}/apply`);
      setSent(true);
      await Promise.all([reload(), refresh()]);
    });

  return (
    <section className="page">
      <h1>{data.name}</h1>
      <p><span className={`school-mark school-${data.school}`} aria-hidden="true" /> {t("classes.publicSummary", { school: data.schoolName, grade: data.grade, victories: data.victories })}</p>
      <p className="presentation">{data.presentation || t("classes.publicNoPresentation")}</p>
      <h2>{t("classes.members")}</h2>
      <ul className="people-grid">
        {data.members.map((m) => (
          <li key={m.username}>
            <Link href={profileOf(m.username)}><Avatar face={m.avatar} frame="portrait" alt="" />{m.username}</Link>
            <small>{t("classes.memberLevel", { level: m.grade })}</small>
          </li>
        ))}
      </ul>
      {me.schoolClass?.id !== data.id && (
        <>
          <h2>{t("classes.joinClass")}</h2>
          {sent ? <p role="status"><T id="classes.applicationSent" values={{ link: (inside) => <Link href="/classes">{inside}</Link> }} /></p>
            : data.applicationBlocked ? <p className="hint">{data.applicationBlocked}</p> : (
              <>
                <p>{t("classes.applicationRule")}</p>
                <button className="primary" disabled={busy} onClick={apply}>{t("classes.apply", { cost: APPLICATION_COST })}</button>
              </>
            )}
          <Failure text={error} />
        </>
      )}
      <p><Link href="/classes">{t("classes.classList")}</Link></p>
    </section>
  );
}
