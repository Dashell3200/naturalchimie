import { refusalName, rubricName } from "@naturalchimie/common/names.ts";
import type { FormEvent } from "react";
import { MAX_USERNAME, MAX_MUTE_DAYS } from "@naturalchimie/common/limits.ts";
import { MAX_REASON, REFUSALS } from "@naturalchimie/common/community.ts";
import { useApi } from "../api.ts";
import type { ModerationQueue } from "../answers.ts";
import { PlayerLink, pressTitle } from "../community.tsx";
import { longTime } from "../dates.ts";
import { t, T, told } from "../i18n.tsx";
import { useAct, Failure, LoadingPage } from "../requests.tsx";
import { Link } from "../router.tsx";

/** Reserved for moderators, appointed by « npm run moderator ». */
export function ModerationPage() {
  const { data, error: loadError, reload } = useApi<ModerationQueue>("/api/moderation");
  const { act, busy, error } = useAct(reload);
  if (!data) return <LoadingPage error={loadError} />;

  const refuse = (event: FormEvent<HTMLFormElement>, id: number) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void act("POST", `/api/moderation/press/${id}`, { accept: false, refusal: Number(form.get("refusal")), note: form.get("note") });
  };
  const mute = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    if (await act("POST", "/api/moderation/mute", { username: values.get("username"), days: Number(values.get("days")) })) form.reset();
  };
  return (
    <section className="page">
      <h1>{t("common.moderation")}</h1>
      <Failure text={error} />

      <h2>{t("staff.pressHeading")}</h2>
      {data.press.length === 0 && <p>{t("staff.nothingToRead")}</p>}
      <ul className="topics press">
        {data.press.map((item) => (
          <li key={item.id}>
            <div>
              <strong>{pressTitle(item)}</strong>
              <p className="hint">{item.rubric !== null && `${told(rubricName(item.rubric))}, `}<T id="staff.pressSignature" values={{ inClass: item.className ? "yes" : "no", author: <PlayerLink name={item.author} />, className: item.className, date: longTime(item.at) }} /></p>
              <p className="presentation">{item.body}</p>
            </div>
            <form className="tools" onSubmit={(event) => refuse(event, item.id)}>
              <button type="button" className="primary" disabled={busy} onClick={() => act("POST", `/api/moderation/press/${item.id}`, { accept: true })}>{t("common.accept")}</button>
              <select name="refusal" aria-label={t("staff.refusalReason")}>{Array.from({ length: REFUSALS }, (_, i) => <option key={i} value={i}>{told(refusalName(i))}</option>)}</select>
              <input name="note" aria-label={t("staff.noteLabel")} placeholder={t("staff.note")} maxLength={MAX_REASON} />
              <button disabled={busy}>{t("staff.refuse")}</button>
            </form>
          </li>
        ))}
      </ul>

      <h2>{t("staff.reports")}</h2>
      {data.reports.length === 0 && <p>{t("staff.noReport")}</p>}
      <ul className="topics press">
        {data.reports.map((r) => (
          <li key={r.id}>
            <div>
              <strong>{r.postId ? <Link href={`/discussion/${r.topicId}`}>{r.topic}</Link> : t("staff.privateMessage", { subject: r.subject! })}</strong>
              <p className="hint"><T id="staff.reportLine" values={{ author: <PlayerLink name={r.author} />, reporter: <PlayerLink name={r.reporter} />, date: longTime(r.at), reason: r.reason }} /></p>
              <p className="presentation">{r.body}</p>
            </div>
            <p className="tools">
              {r.postId && !r.removed && <button className="danger" disabled={busy} onClick={() => act("DELETE", `/api/posts/${r.postId}`)}>{t("staff.erasePost")}</button>}
              {r.postId && r.removed && <small>{t("staff.postErased")}</small>}
              <button disabled={busy} onClick={() => act("POST", `/api/moderation/reports/${r.id}/close`)}>{t("staff.closeReport")}</button>
            </p>
          </li>
        ))}
      </ul>

      <h2>{t("staff.mute")}</h2>
      <p>{t("staff.muteHint")}</p>
      <form className="form" onSubmit={mute}>
        <label>{t("staff.mutedPlayer")}<input name="username" required maxLength={MAX_USERNAME} autoComplete="off" /></label>
        <label>{t("staff.muteDays")}<input name="days" type="number" required min={1} max={MAX_MUTE_DAYS} defaultValue={1} /></label>
        <button className="primary" disabled={busy}>{t("staff.mute")}</button>
      </form>
      <ul className="topics">
        {data.muted.map((m) => (
          <li key={m.username}><span><T id="staff.mutedUntil" values={{ player: <PlayerLink name={m.username} />, date: longTime(m.until) }} /></span><button className="link" disabled={busy} onClick={() => act("POST", "/api/moderation/mute", { username: m.username, days: 0 })}>{t("staff.unmute")}</button></li>
        ))}
      </ul>
    </section>
  );
}
