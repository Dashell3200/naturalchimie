import { useEffect, useState, type FormEvent } from "react";
import { MAX_USERNAME } from "@naturalchimie/common/limits.ts";
import { MAX_MESSAGE, MAX_SUBJECT } from "@naturalchimie/common/community.ts";
import { avatarUrl } from "@naturalchimie/common/avatarParts.ts";
import { useApi } from "../api.ts";
import type { Blacklist, Contact, Mail, Mailbox, MailWithBody, Perks } from "../answers.ts";
import { askReason, Pager, PlayerLink, PostFields, RichText } from "../community.tsx";
import { longTime } from "../dates.ts";
import { t, T } from "../i18n.tsx";
import { useAct, Failure, Loading } from "../requests.tsx";
import { Link, navigate } from "../router.tsx";

/** Addresses: /messages, /messages/envoyes, /messages/archives, /messages/contacts, /messages/ecrire[/pseudo] and /messages/<numéro>. */
export function MessagesPage({ tab, to, refresh }: { tab: string; to: string; refresh: () => Promise<void> }) {
  const box = tab === "envoyes" ? "sent" : tab === "archives" ? "archive" : "inbox";
  return (
    <section className="page owl-desk mailbox">
      <h1 className="sr-only">{t("common.messages")}</h1>
      <nav className="tabs" aria-label={t("community.yourMessages")}>
        <Link href="/messages" aria-current={tab === "" ? "page" : undefined}>{t("community.inbox")}</Link>
        <Link href="/messages/envoyes" aria-current={box === "sent" ? "page" : undefined}>{t("community.sentBox")}</Link>
        <Link href="/messages/archives" aria-current={box === "archive" ? "page" : undefined}>{t("community.archives")}</Link>
        <Link href="/messages/contacts" aria-current={tab === "contacts" ? "page" : undefined}>{t("community.contacts")}</Link>
        <Link href="/messages/ecrire" aria-current={tab === "ecrire" ? "page" : undefined}>{t("community.write")}</Link>
      </nav>
      {tab === "ecrire" ? <Writer to={to} /> : tab === "contacts" ? <Contacts /> : /^\d+$/.test(tab) ? <Reader key={tab} id={tab} refresh={refresh} /> : <Box key={tab} box={box} refresh={refresh} />}
    </section>
  );
}

/** Who a message is from or for, as the sentences of the translation files expect it. */
const fromTo = (mail: Mail) => ({ direction: mail.fromGame ? "game" : mail.sent ? "sent" : "received", player: <PlayerLink name={mail.other} /> });

function Box({ box, refresh }: { box: "inbox" | "archive" | "sent"; refresh: () => Promise<void> }) {
  const [page, setPage] = useState(1);
  const { data, error: loadError, reload } = useApi<Mailbox>(`/api/messages?box=${box}&page=${page}`);
  const { act, busy, error } = useAct(() => Promise.all([reload(), refresh()]));
  if (!data) return <Loading error={loadError} />;
  return (
    <>
      {data.messages.length === 0 && <p>{t("community.noMessage")}</p>}
      {box === "inbox" && data.messages.length > 0 && (
        <p className="tools">
          <button className="link" disabled={busy} onClick={() => act("POST", "/api/messages/all", { do: "read" })}>{t("community.markAllAsRead")}</button>
          <button className="link" disabled={busy} onClick={() => confirm(t("community.archiveAllConfirm")) && act("POST", "/api/messages/all", { do: "archive" })}>{t("community.archiveAll")}</button>
        </p>
      )}
      <ul className="topics">
        {data.messages.map((m) => (
          <li key={m.id} className={!m.sent && !m.read ? "unread" : undefined}>
            <div>
              <Link href={`/messages/${m.id}`}>{m.subject}</Link>{!m.sent && !m.read && <small> {t("community.newMark")}</small>}
              <p className="hint"><T id="community.mailFrom" values={fromTo(m)} /></p>
            </div>
            <p className="hint">{longTime(m.at)}</p>
          </li>
        ))}
      </ul>
      <Pager page={data.page} pages={data.pages} onPage={setPage} />
      <Failure text={error} />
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

function Reader({ id, refresh }: { id: string; refresh: () => Promise<void> }) {
  const { data: mail, error: loadError } = useApi<MailWithBody>(`/api/messages/${id}`);
  const { act, busy, error } = useAct(async () => {});
  const [done, setDone] = useState("");
  // Reading changes the number of unread messages in the menu.
  useEffect(() => { if (mail) void refresh(); }, [mail, refresh]);
  if (!mail) return <Loading error={loadError} />;
  const isFromPlayer = !mail.sent && !mail.fromGame && mail.other !== null;
  const report = async () => {
    const reason = askReason();
    if (reason && (await act("POST", `/api/messages/${id}/report`, { reason }))) setDone(t("community.messageReported"));
  };
  const block = async () => {
    if (confirm(t("community.blockConfirm", { name: mail.other! })) && (await act("POST", "/api/blocks", { username: mail.other, blocked: true }))) setDone(t("community.blockDone", { name: mail.other! }));
  };
  return (
    <>
      <h2>{mail.subject}</h2>
      <p className="hint"><T id="community.mailHeading" values={{ ...fromTo(mail), date: longTime(mail.at) }} /></p>
      <p className="presentation"><RichText text={mail.body} /></p>
      <Failure text={error} />
      {done && <p role="status">{done}</p>}
      <p className="actions">
        {isFromPlayer && <Link href={`/messages/ecrire/${encodeURIComponent(mail.other!)}`} className="primary">{t("community.reply")}</Link>}
        <button disabled={busy} onClick={async () => { if (confirm(t("community.deleteMessageConfirm")) && (await act("DELETE", `/api/messages/${id}`))) navigate(mail.sent ? "/messages/envoyes" : "/messages"); }}>{t("common.delete")}</button>
        {!mail.sent && <button disabled={busy} onClick={async () => { if (await act("POST", `/api/messages/${id}/archive`, { archived: !mail.archived })) navigate(mail.archived ? "/messages/archives" : "/messages"); }}>{mail.archived ? t("community.unarchive") : t("community.archive")}</button>}
        {isFromPlayer && <><button className="link" disabled={busy} onClick={report}>{t("community.report")}</button><button className="link" disabled={busy} onClick={block}>{t("community.addToBlacklist")}</button></>}
      </p>
    </>
  );
}

function Writer({ to }: { to: string }) {
  const { act, busy, error } = useAct(async () => navigate("/messages/envoyes"));
  const { data: perks } = useApi<Perks>("/api/perks");
  const { data: contacts } = useApi<Contact[]>("/api/contacts");
  const send = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const { to: name, subject, body } = Object.fromEntries(new FormData(event.currentTarget));
    void act("POST", "/api/messages", { to: String(name).trim(), subject, body });
  };
  return (
    <form className="page writer" onSubmit={send}>
      <label>{t("community.recipient")}<input name="to" required maxLength={MAX_USERNAME} defaultValue={to} autoComplete="off" list="contacts" /></label>
      <datalist id="contacts">{contacts?.map((c) => <option key={c.username} value={c.username} />)}</datalist>
      <label>{t("community.subject")}<input name="subject" required maxLength={MAX_SUBJECT} /></label>
      <PostFields perks={{ pin: false, stamps: 0, smileys: [], ...perks, colors: [] }} maxLength={MAX_MESSAGE} />
      <Failure text={error} />
      <p><button className="primary" disabled={busy}>{t("common.send")}</button></p>
    </form>
  );
}
