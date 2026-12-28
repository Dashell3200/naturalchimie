/** The game's sub-forums in the forum of Eternaltwin. */
import { useState, type FormEvent } from "react";
import { MAX_POST, MAX_TOPIC_TITLE } from "@naturalchimie/common/community.ts";
import { api, useApi } from "../core/api.ts";
import type { Community, CommunityForum, CommunityTopic, CreatedElsewhere } from "../core/answers.ts";
import { AllowAgain } from "../components/AllowAgain.tsx";
import { Pager } from "../components/community.tsx";
import { CommunityText } from "../components/CommunityText.tsx";
import { longTime } from "../core/dates.ts";
import { t, T } from "../core/i18n.tsx";
import { language } from "../core/language.ts";
import { Failure, useAct, useAction } from "../core/requests.tsx";
import { Link, navigate } from "../core/router.tsx";
import { Waiting } from "./Waiting.tsx";

const Body = () => <textarea name="body" aria-label={t("community.yourMessage")} rows={7} required maxLength={MAX_POST} />;

/** Why there is no form, and how to get one. */
const NoWriting = ({ writing }: { writing: Community["writing"] }) =>
  writing === "signIn" ? <AllowAgain>{t("community.allowForum")}</AllowAgain> : <p className="hint">{t("community.forumClosed")}</p>;

/** Their list, among the other forums. */
export function CommunityForums() {
  const { data, error } = useApi<CommunityForum[]>(`/api/community?language=${language.code}`);
  return (
    <>
      <h2>{t("community.sharedForums")}</h2>
      <Failure text={error} />
      <ul className="topics">
        {data?.map((forum) => <li key={forum.id}><Link href={`/forum/eternaltwin/${forum.id}`}>{forum.name}</Link><p className="hint">{t("community.topicCount", { count: forum.topics })}</p></li>)}
      </ul>
    </>
  );
}

export function CommunityPage({ id }: { id: string }) {
  const [page, setPage] = useState(1);
  const { data, error: loadError } = useApi<Community>(`/api/community/forums/${id}?page=${page}`);
  const [writing, setWriting] = useState(false);
  const { run, busy, error } = useAction();
  if (!data) return <Waiting error={loadError} />;

  const open = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await run(async () => {
      const topic = await api<CreatedElsewhere>("POST", `/api/community/forums/${id}`, { title: form.get("title"), body: form.get("body") });
      navigate(`/forum/eternaltwin/sujet/${topic.id}`);
    });
  };
  return (
    <section className="page">
      <h1>{data.name}</h1>
      <p><Link href="/forum">{t("community.allForums")}</Link> <a href={data.url} target="_blank" rel="noopener">{t("community.openOnEternaltwin")}</a></p>
      {data.writing !== "yes" ? <NoWriting writing={data.writing} /> : !writing && <p><button className="primary" onClick={() => setWriting(true)}>{t("community.openTopic")}</button></p>}
      {writing && (
        <form className="page writer" onSubmit={open}>
          <label>{t("community.topicTitle")}<input name="title" required maxLength={MAX_TOPIC_TITLE} autoFocus /></label>
          <Body />
          <Failure text={error} />
          <p><button className="primary" disabled={busy}>{t("community.publish")}</button> <button type="button" className="link" onClick={() => setWriting(false)}>{t("common.cancel")}</button></p>
        </form>
      )}
      {data.topics.length === 0 && <p>{t("community.noTopic")}</p>}
      <ul className="topics">
        {data.topics.map((topic) => (
          <li key={topic.id}>
            <div>
              <Link href={`/forum/eternaltwin/sujet/${topic.id}`}>{topic.title}</Link>
              {topic.pinned && <small> {t("community.pinnedMark")}</small>}{topic.locked && <small> {t("community.lockedMark")}</small>}
            </div>
            <p className="hint">{t("community.answers", { count: topic.answers })}{topic.lastAt && <><br /><T id="community.lastPost" values={{ date: longTime(topic.lastAt), author: topic.lastAuthor ?? "" }} /></>}</p>
          </li>
        ))}
      </ul>
      <Pager page={data.page} pages={data.pages} onPage={setPage} />
    </section>
  );
}

export function CommunityTopicPage({ id }: { id: string }) {
  const [page, setPage] = useState<number>();
  const { data, error: loadError, reload } = useApi<CommunityTopic>(`/api/community/topics/${id}${page ? `?page=${page}` : ""}`);
  const { act, busy, error } = useAct(reload);
  if (!data) return <Waiting error={loadError} />;

  const answer = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!(await act("POST", `/api/community/topics/${id}`, { body: new FormData(form).get("body") }))) return;
    form.reset();
    setPage(undefined); // the reply is on the last page
  };
  return (
    <section className="page">
      <h1>{data.title}</h1>
      <p><Link href={`/forum/eternaltwin/${data.forum.id}`}>{t("community.backToForum", { forum: data.forum.name })}</Link> <a href={data.url} target="_blank" rel="noopener">{t("community.openOnEternaltwin")}</a></p>
      <Pager page={data.page} pages={data.pages} onPage={setPage} />
      <ol className="posts">
        {data.posts.map((post) => (
          <li key={post.id}>
            <strong>{post.author}</strong>
            <div>
              <a className="hint" href={post.url} target="_blank" rel="noopener"><time dateTime={post.at}>{longTime(post.at)}</time></a>
              {post.html === null ? <p className="hint">{t("community.postErased")}</p> : <CommunityText html={post.html} />}
            </div>
          </li>
        ))}
      </ol>
      <Pager page={data.page} pages={data.pages} onPage={setPage} />
      {data.writing !== "yes" ? <NoWriting writing={data.writing} /> : (
        <form className="page writer" onSubmit={answer}>
          <h2>{t("community.reply")}</h2>
          <Body />
          <Failure text={error} />
          <p><button className="primary" disabled={busy}>{t("community.reply")}</button></p>
        </form>
      )}
    </section>
  );
}
