import { useState, type FormEvent } from "react";
import { MAX_POST, MAX_TOPIC_TITLE } from "../../community.ts";
import { api, messageOf, useApi } from "../api.ts";
import type { Created, ForumList, ForumTopics, TopicView } from "../../contract.ts";
import { Avatar } from "../Avatar.tsx";
import { askReason, inkOf, longTime, Pager, PlayerLink, PostFields, RichText, useAct } from "../community.tsx";
import { plural } from "../items.tsx";
import { Link, navigate } from "../router.tsx";

const Waiting = ({ error }: { error: string }) => (
  <section className="page">
    <p role={error ? "alert" : undefined}>{error || "Chargement…"}</p>
    {error && <p><Link href="/forum">Tous les forums</Link></p>}
  </section>
);

export function ForumsPage() {
  const { data, error } = useApi<ForumList>("/api/forums");
  if (!data) return <Waiting error={error} />;
  return (
    <section className="page">
      <h1>Forums</h1>
      <ul className="forums">
        {data.map((f) => (
          <li key={f.id}>
            <h2>{f.blocked ? f.name : <Link href={`/forum/${f.id}`}>{f.name}</Link>}{f.unread > 0 && !f.blocked && <small className="fresh">{plural(f.unread, "nouveauté")}</small>}</h2>
            <p>{f.description}</p>
            <p className="hint">{f.blocked ?? (f.lastAt ? `${plural(f.topics, "discussion")}, dernier message le ${longTime(f.lastAt)}` : "Aucune discussion pour l'instant.")}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function ForumPage({ id }: { id: string }) {
  const [page, setPage] = useState(1);
  const { data, error: loadError, reload } = useApi<ForumTopics>(`/api/forums/${id}?page=${page}`);
  const reading = useAct(reload);
  const [writing, setWriting] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  if (!data) return <Waiting error={loadError} />;

  const open = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    try {
      const topic = await api<Created>("POST", `/api/forums/${id}`, { title: form.get("title"), body: form.get("body"), color: form.get("color") || null });
      navigate(`/discussion/${topic.id}`);
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  };
  return (
    <section className="page">
      <h1>{data.name}</h1>
      <p>{data.description} <Link href="/forum">Tous les forums</Link>{data.topics.some((t) => t.unread) && <> <button className="link" disabled={reading.busy} onClick={() => reading.act("POST", `/api/forums/${id}/read`)}>Marquer tous lus</button></>}</p>
      {data.writeBlocked ? <p className="hint">{data.writeBlocked}</p> : !writing && <p><button className="primary" onClick={() => setWriting(true)}>Ouvrir une discussion</button></p>}
      {writing && (
        <form className="page writer" onSubmit={open}>
          <label>Titre<input name="title" required maxLength={MAX_TOPIC_TITLE} autoFocus /></label>
          <PostFields perks={data.perks} maxLength={MAX_POST} />
          {error && <p role="alert" className="error">{error}</p>}
          <p><button className="primary" disabled={busy}>Publier</button> <button type="button" className="link" onClick={() => setWriting(false)}>Annuler</button></p>
        </form>
      )}
      {data.topics.length === 0 && <p>Aucune discussion pour l'instant.</p>}
      <ul className="topics">
        {data.topics.map((t) => (
          <li key={t.id} className={t.unread ? "unread" : undefined}>
            <div>
              <Link href={`/discussion/${t.id}`}>{t.title}</Link>
              {t.unread && <small> nouveau</small>}
              {t.pinned && <small> épinglée</small>}{t.locked && <small> fermée</small>}
              <p className="hint">ouverte par <PlayerLink name={t.author} /></p>
            </div>
            <p className="hint">{plural(t.answers, "réponse")}<br />{longTime(t.lastAt)}, <PlayerLink name={t.lastAuthor} /></p>
          </li>
        ))}
      </ul>
      <Pager page={data.page} pages={data.pages} onPage={setPage} />
    </section>
  );
}

export function TopicPage({ id }: { id: string }) {
  const [page, setPage] = useState<number>();
  const { data, error: loadError, reload } = useApi<TopicView>(`/api/topics/${id}${page ? `?page=${page}` : ""}`);
  const { act, busy, error } = useAct(reload);
  const [reported, setReported] = useState<number[]>([]);
  if (!data) return <Waiting error={loadError} />;

  const answer = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    if (!(await act("POST", `/api/topics/${id}`, { body: values.get("body"), color: values.get("color") || null }))) return;
    form.reset();
    setPage(undefined); // la réponse est sur la dernière page
  };
  const report = async (post: number) => {
    const reason = askReason();
    if (reason && (await act("POST", `/api/posts/${post}/report`, { reason }))) setReported([...reported, post]);
  };
  const setState = (change: { pinned?: boolean; locked?: boolean }) => act("POST", `/api/topics/${id}/state`, { pinned: data.pinned, locked: data.locked, ...change });
  return (
    <section className="page">
      <h1>{data.title}</h1>
      <p><Link href={`/forum/${data.forum.id}`}>Retour : {data.forum.name}</Link></p>
      {data.moderator && (
        <p className="actions">
          <button disabled={busy} onClick={() => setState({ pinned: !data.pinned })}>{data.pinned ? "Ne plus épingler" : "Épingler"}</button>
          <button disabled={busy} onClick={() => setState({ locked: !data.locked })}>{data.locked ? "Rouvrir" : "Fermer"} la discussion</button>
        </p>
      )}
      <Pager page={data.page} pages={data.pages} onPage={setPage} />
      <ol className="posts">
        {data.posts.map((p) => (
          <li key={p.id}>
            <div className="writer-card">
              {p.author && <Avatar face={p.author.avatar} frame="portrait" alt="" />}
              <div>
                <strong><PlayerLink name={p.author?.username ?? null} /></strong>
                {p.author && <small>{p.author.school && <span className={`school-mark school-${p.author.school}`} aria-hidden="true" />}{p.author.title}{p.author.moderator && ", modération"}</small>}
              </div>
            </div>
            <div>
              <time className="hint" dateTime={p.at}>{longTime(p.at)}</time>
              {p.body === null
                ? <p className="hint">{p.removedBy === "author" ? "Message effacé par son auteur." : "Message effacé par la modération."}</p>
                : <p className="body" style={{ color: inkOf(p.color) }}><RichText text={p.body} /></p>}
              {p.body !== null && (
                <p className="tools">
                  {(p.mine || data.moderator) && <button className="link" disabled={busy} onClick={() => confirm("Effacer ce message ?") && act("DELETE", `/api/posts/${p.id}`)}>Effacer</button>}
                  {!p.mine && !data.moderator && (reported.includes(p.id) ? <small>Signalé</small> : <button className="link" disabled={busy} onClick={() => report(p.id)}>Signaler</button>)}
                </p>
              )}
            </div>
          </li>
        ))}
      </ol>
      <Pager page={data.page} pages={data.pages} onPage={setPage} />
      {error && <p role="alert" className="error">{error}</p>}
      {data.writeBlocked ? <p className="hint">{data.writeBlocked}</p> : (
        <form className="page writer" onSubmit={answer}>
          <h2>Répondre</h2>
          <PostFields perks={data.perks} maxLength={MAX_POST} />
          <p><button className="primary" disabled={busy}>Répondre</button></p>
        </form>
      )}
    </section>
  );
}
