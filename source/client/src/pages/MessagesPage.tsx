import { useEffect, useState, type FormEvent } from "react";
import { MAX_USERNAME } from "@naturalchimie/common/limits.ts";
import { MAX_MESSAGE, MAX_RECIPIENTS, MAX_SUBJECT, MIN_SUBJECT } from "@naturalchimie/common/community.ts";
import { avatarUrl } from "@naturalchimie/common/avatarParts.ts";
import { AllowAgain } from "../components/AllowAgain.tsx";
import { api, useApi } from "../core/api.ts";
import type { Blacklist, Contact, Letter, MailList, Me, NewThread, Thread } from "../core/answers.ts";
import { Pager, PlayerLink, RichText } from "../components/community.tsx";
import { CommunityText } from "../components/CommunityText.tsx";
import { longTime } from "../core/dates.ts";
import { t } from "../core/i18n.tsx";
import { useAct, useAction, Failure, Loading } from "../core/requests.tsx";
import { Link, navigate } from "../core/router.tsx";
import { hasEternaltwin } from "../core/signIn.ts";

type Refresh = () => Promise<void>;
type Props = { tab: string; to: string; me: Me; refresh: Refresh; recount: Refresh };
/** Addresses: /messages, /messages/archives, /messages/contacts, /messages/ecrire[/username], /messages/<thread>, and /messages/courrier/<number> for a letter from the game. */
export function MessagesPage({ tab, to, me, refresh, recount }: Props) {
  // Without Eternaltwin, only the game writes.
  const tabs = [
    ["", t("community.inbox")],
    ["archives", t("community.archives")],
    ["contacts", t("community.contacts")],
    ...(hasEternaltwin ? [["ecrire", t("community.write")]] : []),
  ];
  return (
    <section className="page owl-desk mailbox">
      <h1 className="sr-only">{t("common.messages")}</h1>
      <nav className="tabs" aria-label={t("community.yourMessages")}>
        {tabs.map(([id, name]) => <Link key={id} href={id ? `/messages/${id}` : "/messages"} aria-current={tab === id ? "page" : undefined}>{name}</Link>)}
      </nav>
      {tab === "ecrire" ? <Writer to={to} />
        : tab === "contacts" ? <Contacts />
        : tab === "courrier" ? <LetterView key={to} id={to} refresh={refresh} />
        : tab === "" || tab === "archives" ? <Mails key={tab} folder={tab ? "archive" : "inbox"} />
        : <ThreadView key={tab} id={tab} me={me} recount={recount} />}
    </section>
  );
}

function Mails({ folder }: { folder: "inbox" | "archive" }) {
  const [page, setPage] = useState(1);
  const { data, error } = useApi<MailList>(`/api/mail?folder=${folder}&page=${page}`);
  if (!data) return <Loading error={error} />;
  return (
    <>
      {!data.allowed && <AllowAgain>{t("community.allowMessages")}</AllowAgain>}
      {data.allowed && data.items.length === 0 && <p>{t("community.noMessage")}</p>}
      <ul className="topics">
        {data.items.map(({ id, title, people, unread, at }) => (
          <li key={id} className={unread ? "unread" : undefined}>
            <div>
              <Link href={people ? `/messages/${id}` : `/messages/courrier/${id}`}>{title}</Link>{unread && <small> {t("community.newMark")}</small>}
              <p className="hint">{people ? people.map((person) => person.name).join(", ") : t("community.journalName")}</p>
            </div>
            <p className="hint">{longTime(at)}</p>
          </li>
        ))}
      </ul>
      <Pager page={data.page} pages={data.pages} onPage={setPage} />
    </>
  );
}

function ThreadView({ id, me, recount }: { id: string; me: Me; recount: Refresh }) {
  const [before, setBefore] = useState<number>();
  const { data, error: loadError, reload } = useApi<Thread>(`/api/threads/${id}${before ? `?before=${before}` : ""}`);
  const { act, busy, error } = useAct(reload);
  const leaving = useAction();
  const [done, setDone] = useState("");
  const last = data?.messages.at(-1)?.number;
  const isNew = before === undefined && data !== null && data.unread > 0;
  // Said once the messages are on screen.
  useEffect(() => {
    if (isNew && last) void api("POST", `/api/threads/${id}/read`, { upTo: last }).then(recount, () => {});
  }, [isNew, last]);
  if (!data) return <Loading error={loadError} />;

  const answer = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!(await act("POST", `/api/threads/${id}`, { body: new FormData(form).get("body") }))) return;
    form.reset();
    setBefore(undefined);
  };
  const block = async (username: string) => {
    if (confirm(t("community.blockConfirm", { name: username })) && (await act("POST", "/api/blocks", { username, blocked: true }))) setDone(t("community.blockDone", { name: username }));
  };
  const leave = () => confirm(t("community.leaveThreadConfirm")) && leaving.run(async () => {
    await api("DELETE", `/api/threads/${id}`);
    navigate("/messages");
  });
  const others = data.people.filter((person) => person.name !== me.username);
  return (
    <>
      <h2>{data.title}</h2>
      <ul className="topics contacts">
        {others.map((person) => (
          <li key={person.name}>
            {person.plays ? <PlayerLink name={person.name} /> : person.name}
            {person.plays && <button className="link" disabled={busy} onClick={() => block(person.name)}>{t("community.addToBlacklist")}</button>}
          </li>
        ))}
      </ul>
      {data.messages[0]?.number > 1 && <p><button className="link" onClick={() => setBefore(data.messages[0].number)}>{t("community.olderMessages")}</button></p>}
      <ol className="posts">
        {data.messages.map((message) => (
          <li key={message.number}>
            <strong>{message.author?.plays ? <PlayerLink name={message.author.name} /> : message.author?.name}</strong>
            <div>
              <time className="hint" dateTime={message.at}>{longTime(message.at)}</time>
              {message.html === null ? <p className="hint">{t("community.postErased")}</p> : <CommunityText html={message.html} />}
            </div>
          </li>
        ))}
      </ol>
      {before && <p><button className="link" onClick={() => setBefore(undefined)}>{t("community.latestMessages")}</button></p>}
      <Failure text={error || leaving.error} />
      {done && <p role="status">{done}</p>}
      {data.canWrite && (
        <form className="page writer" onSubmit={answer}>
          <textarea name="body" aria-label={t("community.yourMessage")} rows={5} required maxLength={MAX_MESSAGE} />
          <p><button className="primary" disabled={busy}>{t("community.reply")}</button></p>
        </form>
      )}
      <p className="actions">
        <button disabled={busy} onClick={() => act("POST", `/api/threads/${id}/archive`, { archived: !data.archived })}>{data.archived ? t("community.unarchive") : t("community.archive")}</button>
        <button disabled={leaving.busy} onClick={leave}>{t("community.leaveThread")}</button>
        <a href={data.url} target="_blank" rel="noopener">{t("community.openOnEternaltwin")}</a>
      </p>
    </>
  );
}

function LetterView({ id, refresh }: { id: string; refresh: Refresh }) {
  const { data: letter, error: loadError } = useApi<Letter>(`/api/letters/${id}`);
  const { act, busy, error } = useAct(async () => navigate("/messages"));
  // Reading changes the number of unread messages in the menu.
  useEffect(() => { if (letter) void refresh(); }, [letter, refresh]);
  if (!letter) return <Loading error={loadError} />;
  return (
    <>
      <h2>{letter.subject}</h2>
      <ol className="posts">
        <li>
          <strong>{t("community.journalName")}</strong>
          <div>
            <time className="hint" dateTime={letter.at}>{longTime(letter.at)}</time>
            <p><RichText text={letter.body} /></p>
          </div>
        </li>
      </ol>
      <Failure text={error} />
      <p className="actions">
        <button disabled={busy} onClick={() => act("POST", `/api/letters/${id}/archive`, { archived: !letter.archived })}>{letter.archived ? t("community.unarchive") : t("community.archive")}</button>
        <button disabled={busy} onClick={() => confirm(t("community.deleteMessageConfirm")) && act("DELETE", `/api/letters/${id}`)}>{t("common.delete")}</button>
      </p>
    </>
  );
}

/** The player's contacts, and their blacklist. */
function Contacts() {
  const contacts = useApi<Contact[]>("/api/contacts");
  const blocks = useApi<Blacklist>("/api/blocks");
  const { act, busy, error } = useAct(() => Promise.all([contacts.reload(), blocks.reload()]));
  if (!contacts.data || !blocks.data) return <Loading error={contacts.error || blocks.error} />;
  const add = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    if (await act("POST", "/api/contacts", { username: String(new FormData(form).get("name")).trim(), contact: true })) form.reset();
  };
  return (
    <>
      <form className="inline" onSubmit={add}><label>{t("community.addContact")}{" "}<input name="name" required maxLength={MAX_USERNAME} autoComplete="off" /></label> <button className="primary" disabled={busy}>{t("common.add")}</button></form>
      <Failure text={error} />
      {contacts.data.length === 0 && <p>{t("community.noContact")}</p>}
      <ul className="topics contacts">
        {contacts.data.map((c) => (
          <li key={c.username}>
            <div><img src={avatarUrl(c.avatar, "portrait")} alt="" /> <PlayerLink name={c.username} /> <small>{c.gradeName}</small></div>
            <p className="tools">
              <Link href={`/messages/ecrire/${encodeURIComponent(c.username)}`}>{t("community.write")}</Link>
              <button className="link" disabled={busy} onClick={() => act("POST", "/api/contacts", { username: c.username, contact: false })}>{t("community.removeContact")}</button>
            </p>
          </li>
        ))}
      </ul>
      {blocks.data.length > 0 && (
        <>
          <h2>{t("community.blacklist")}</h2>
          <p>{t("community.blacklistHint")}</p>
          <ul className="topics">
            {blocks.data.map((name) => (
              <li key={name}><PlayerLink name={name} /><button className="link" disabled={busy} onClick={() => act("POST", "/api/blocks", { username: name, blocked: false })}>{t("community.unblock")}</button></li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function Writer({ to }: { to: string }) {
  const { run, busy, error } = useAction();
  const { data: contacts } = useApi<Contact[]>("/api/contacts");
  const send = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const { to: names, title, body } = Object.fromEntries(new FormData(event.currentTarget));
    void run(async () => {
      const recipients = String(names).split(/[,،、，]/).map((name) => name.trim()).filter(Boolean);
      const { id, refused } = await api<NewThread>("POST", "/api/threads", { to: recipients, title, body });
      if (refused.length) alert(t("community.refusedBy", { names: refused.join(", ") }));
      navigate(`/messages/${id}`);
    });
  };
  return (
    <form className="page writer" onSubmit={send}>
      <label>{t("community.recipients")}<input name="to" required maxLength={(MAX_USERNAME + 2) * MAX_RECIPIENTS} defaultValue={to} autoComplete="off" list="contacts" /></label>
      <datalist id="contacts">{contacts?.map((c) => <option key={c.username} value={c.username} />)}</datalist>
      <label>{t("community.subject")}<input name="title" required minLength={MIN_SUBJECT} maxLength={MAX_SUBJECT} /></label>
      <textarea name="body" aria-label={t("community.yourMessage")} rows={7} required maxLength={MAX_MESSAGE} />
      <Failure text={error} />
      <p><button className="primary" disabled={busy}>{t("common.send")}</button></p>
    </form>
  );
}
