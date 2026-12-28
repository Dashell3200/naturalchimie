import { useState, type FormEvent } from "react";
import { MAX_POST, MAX_TOPIC_TITLE } from "@naturalchimie/common/community.ts";
import { api, useApi } from "../api.ts";
import type { Community, Created, ForumList, ForumTopics, TopicView } from "../answers.ts";
import { Avatar } from "../Avatar.tsx";
import { askReason, inkOf, Pager, PlayerLink, PostFields, RichText } from "../community.tsx";
import { longTime } from "../dates.ts";
import { t, T } from "../i18n.tsx";
import { useAct, useAction, Failure, LoadingPage } from "../requests.tsx";
import { Link, navigate } from "../router.tsx";

const Waiting = ({ error }: { error: string }) => <LoadingPage error={error}>{error && <p><Link href="/forum">{t("community.allForums")}</Link></p>}</LoadingPage>;

export function ForumsPage() {
  const { data, error } = useApi<ForumList>("/api/forums");
  if (!data) return <Waiting error={error} />;
  return (
    <section className="page">
      <h1>{t("community.forums")}</h1>
      <ul className="forums">
        {data.map((f) => (
          <li key={f.id}>
            <h2>{f.blocked ? f.name : <Link href={`/forum/${f.id}`}>{f.name}</Link>}{f.unread > 0 && !f.blocked && <small className="fresh">{t("community.forumNews", { count: f.unread })}</small>}</h2>
            <p>{f.description}</p>
            <p className="hint">{f.blocked ?? (f.lastAt ? t("community.forumSummary", { topics: f.topics, date: longTime(f.lastAt) }) : t("community.noTopic"))}</p>
          </li>
        ))}
      </ul>
      <EternaltwinForum />
    </section>
  );
}

/** The forum shared with the other games opens over there. Without an answer from it, the page does without. */
function EternaltwinForum() {
  const { data } = useApi<Community>("/api/community");
  if (!data) return null;
  return (
    <>
      <h2><a href={data.url} target="_blank" rel="noopener">{t("community.eternaltwinForum")}</a></h2>
      <p>{t("community.eternaltwinForumHint")}</p>
      <ul className="topics">
        {data.threads.map((thread) => (
          <li key={thread.url}>
            <a href={thread.url} target="_blank" rel="noopener">{thread.title}</a>
            <p className="hint">{t("community.answers", { count: thread.answers })}{thread.lastAt && <><br /><T id="community.lastPost" values={{ date: longTime(thread.lastAt), author: thread.lastAuthor ?? "" }} /></>}</p>
          </li>
        ))}
      </ul>
    </>
  );
}

export function ForumPage({ id }: { id: string }) {
  const [page, setPage] = useState(1);
  const { data, error: loadError, reload } = useApi<ForumTopics>(`/api/forums/${id}?page=${page}`);
  const reading = useAct(reload);
  const [writing, setWriting] = useState(false);
  const { run, busy, error } = useAction();
  if (!data) return <Waiting error={loadError} />;

  const open = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await run(async () => {
      const topic = await api<Created>("POST", `/api/forums/${id}`, { title: form.get("title"), body: form.get("body"), color: form.get("color") || null });
      navigate(`/discussion/${topic.id}`);
    });
  };
  return (
    <section className="page">
      <h1>{data.name}</h1>
      <p>{data.description} <Link href="/forum">{t("community.allForums")}</Link>{data.topics.some((topic) => topic.unread) && <> <button className="link" disabled={reading.busy} onClick={() => reading.act("POST", `/api/forums/${id}/read`)}>{t("community.markAllRead")}</button></>}</p>
      {data.writeBlocked ? <p className="hint">{data.writeBlocked}</p> : !writing && <p><button className="primary" onClick={() => setWriting(true)}>{t("community.openTopic")}</button></p>}
      {writing && (
        <form className="page writer" onSubmit={open}>
          <label>{t("community.topicTitle")}<input name="title" required maxLength={MAX_TOPIC_TITLE} autoFocus /></label>
          <PostFields perks={data.perks} maxLength={MAX_POST} />
          <Failure text={error} />
          <p><button className="primary" disabled={busy}>{t("community.publish")}</button> <button type="button" className="link" onClick={() => setWriting(false)}>{t("common.cancel")}</button></p>
        </form>
      )}
      {data.topics.length === 0 && <p>{t("community.noTopic")}</p>}
      <ul className="topics">
        {data.topics.map((topic) => (
          <li key={topic.id} className={topic.unread ? "unread" : undefined}>
            <div>
              <Link href={`/discussion/${topic.id}`}>{topic.title}</Link>
              {topic.unread && <small> {t("community.newMark")}</small>}
              {topic.pinned && <small> {t("community.pinnedMark")}</small>}{topic.locked && <small> {t("community.lockedMark")}</small>}
              <p className="hint"><T id="community.openedBy" values={{ author: <PlayerLink name={topic.author} /> }} /></p>
            </div>
            <p className="hint">{t("community.answers", { count: topic.answers })}<br /><T id="community.lastPost" values={{ date: longTime(topic.lastAt), author: <PlayerLink name={topic.lastAuthor} /> }} /></p>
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
    setPage(undefined); // the reply is on the last page
  };
  const report = async (post: number) => {
    const reason = askReason();
    if (reason && (await act("POST", `/api/posts/${post}/report`, { reason }))) setReported([...reported, post]);
  };
  const setState = (change: { pinned?: boolean; locked?: boolean }) => act("POST", `/api/topics/${id}/state`, { pinned: data.pinned, locked: data.locked, ...change });
  return (
    <section className="page">
      <h1>{data.title}</h1>
      <p><Link href={`/forum/${data.forum.id}`}>{t("community.backToForum", { forum: data.forum.name })}</Link></p>
      {data.moderator && (
        <p className="actions">
          <button disabled={busy} onClick={() => setState({ pinned: !data.pinned })}>{data.pinned ? t("community.unpin") : t("community.pin")}</button>
          <button disabled={busy} onClick={() => setState({ locked: !data.locked })}>{data.locked ? t("community.reopenTopic") : t("community.closeTopic")}</button>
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
                {p.author && <small>{p.author.school && <span className={`school-mark school-${p.author.school}`} aria-hidden="true" />}{p.author.moderator ? t("community.moderatorTitle", { title: p.author.title }) : p.author.title}</small>}
              </div>
            </div>
            <div>
              <time className="hint" dateTime={p.at}>{longTime(p.at)}</time>
              {p.body === null
                ? <p className="hint">{p.removedBy === "author" ? t("community.erasedByAuthor") : t("community.erasedByModeration")}</p>
                : <p className="body" style={{ color: inkOf(p.color) }}><RichText text={p.body} /></p>}
              {p.body !== null && (
                <p className="tools">
                  {(p.mine || data.moderator) && <button className="link" disabled={busy} onClick={() => confirm(t("community.eraseConfirm")) && act("DELETE", `/api/posts/${p.id}`)}>{t("community.erase")}</button>}
                  {!p.mine && !data.moderator && (reported.includes(p.id) ? <small>{t("community.reported")}</small> : <button className="link" disabled={busy} onClick={() => report(p.id)}>{t("community.report")}</button>)}
                </p>
              )}
            </div>
          </li>
        ))}
      </ol>
      <Pager page={data.page} pages={data.pages} onPage={setPage} />
      <Failure text={error} />
      {data.writeBlocked ? <p className="hint">{data.writeBlocked}</p> : (
        <form className="page writer" onSubmit={answer}>
          <h2>{t("community.reply")}</h2>
          <PostFields perks={data.perks} maxLength={MAX_POST} />
          <p><button className="primary" disabled={busy}>{t("community.reply")}</button></p>
        </form>
      )}
    </section>
  );
}
