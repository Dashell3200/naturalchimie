import type { FormEvent } from "react";
import { ARTICLE_RUBRICS, MAX_REASON, REFUSALS } from "../../community.ts";
import { useApi } from "../api.ts";
import type { ModerationQueue } from "../../contract.ts";
import { longTime, PlayerLink, useAct } from "../community.tsx";
import { plural } from "../items.tsx";
import { Link } from "../router.tsx";

/** Réservée aux modérateurs, nommés par « npm run moderator ». */
export function ModerationPage() {
  const { data, error: loadError, reload } = useApi<ModerationQueue>("/api/moderation");
  const { act, busy, error } = useAct(reload);
  if (!data) return <section className="page"><p role={loadError ? "alert" : undefined}>{loadError || "Chargement…"}</p></section>;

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
      <h1>Modération</h1>
      {error && <p role="alert" className="error">{error}</p>}

      <h2>Textes pour le journal</h2>
      {data.press.length === 0 && <p>Rien à lire.</p>}
      <ul className="topics press">
        {data.press.map((item) => (
          <li key={item.id}>
            <div>
              <strong>{item.kind === "article" ? item.title : `Petite annonce, ${plural(item.days!, "jour")}`}</strong>
              <p className="hint">{item.rubric !== null && `${ARTICLE_RUBRICS[item.rubric]}, `}de <PlayerLink name={item.author} />{item.className && ` pour la classe ${item.className}`}, le {longTime(item.at)}</p>
              <p className="presentation">{item.body}</p>
            </div>
            <form className="tools" onSubmit={(event) => refuse(event, item.id)}>
              <button type="button" className="primary" disabled={busy} onClick={() => act("POST", `/api/moderation/press/${item.id}`, { accept: true })}>Accepter</button>
              <select name="refusal" aria-label="Raison du refus">{REFUSALS.map((r, i) => <option key={r} value={i}>{r}</option>)}</select>
              <input name="note" aria-label="Précision pour l'auteur" placeholder="Précision" maxLength={MAX_REASON} />
              <button disabled={busy}>Refuser</button>
            </form>
          </li>
        ))}
      </ul>

      <h2>Signalements</h2>
      {data.reports.length === 0 && <p>Aucun signalement.</p>}
      <ul className="topics press">
        {data.reports.map((r) => (
          <li key={r.id}>
            <div>
              <strong>{r.postId ? <Link href={`/discussion/${r.topicId}`}>{r.topic}</Link> : `Message privé : ${r.subject}`}</strong>
              <p className="hint">écrit par <PlayerLink name={r.author} />, signalé par <PlayerLink name={r.reporter} /> le {longTime(r.at)} : {r.reason}</p>
              <p className="presentation">{r.body}</p>
            </div>
            <p className="tools">
              {r.postId && !r.removed && <button className="danger" disabled={busy} onClick={() => act("DELETE", `/api/posts/${r.postId}`)}>Effacer le message</button>}
              {r.postId && r.removed && <small>Message effacé</small>}
              <button disabled={busy} onClick={() => act("POST", `/api/moderation/reports/${r.id}/close`)}>Classer</button>
            </p>
          </li>
        ))}
      </ul>

      <h2>Retirer la parole</h2>
      <p>Le joueur continue à jouer, mais n'écrit plus sur les forums, dans le journal, ni aux autres joueurs.</p>
      <form className="form" onSubmit={mute}>
        <label>Joueur<input name="username" required maxLength={20} autoComplete="off" /></label>
        <label>Jours<input name="days" type="number" required min={1} max={365} defaultValue={1} /></label>
        <button className="primary" disabled={busy}>Retirer la parole</button>
      </form>
      <ul className="topics">
        {data.muted.map((m) => (
          <li key={m.username}><span><PlayerLink name={m.username} />, jusqu'au {longTime(m.until)}</span><button className="link" disabled={busy} onClick={() => act("POST", "/api/moderation/mute", { username: m.username, days: 0 })}>Rendre la parole</button></li>
        ))}
      </ul>
    </section>
  );
}
