import { useEffect, useState, type FormEvent } from "react";
import { MAX_MESSAGE, MAX_SUBJECT } from "../../community.ts";
import { avatarUrl } from "../../avatarParts.ts";
import { useApi } from "../api.ts";
import type { Contact, Mail, Mailbox, Perks } from "../../contract.ts";
import { askReason, longTime, Pager, PlayerLink, PostFields, RichText, useAct } from "../community.tsx";
import { Link, navigate } from "../router.tsx";

/** Adresses : /messages, /messages/envoyes, /messages/archives, /messages/contacts, /messages/ecrire[/pseudo] et /messages/<numéro>. */
export function MessagesPage({ tab, to, refresh }: { tab: string; to: string; refresh: () => Promise<void> }) {
  const box = tab === "envoyes" ? "sent" : tab === "archives" ? "archive" : "inbox";
  return (
    <section className="page owl-desk mailbox">
      <h1 className="sr-only">Messages</h1>
      <nav className="tabs" aria-label="Vos messages">
        <Link href="/messages" aria-current={tab === "" ? "page" : undefined}>Reçus</Link>
        <Link href="/messages/envoyes" aria-current={box === "sent" ? "page" : undefined}>Envoyés</Link>
        <Link href="/messages/archives" aria-current={box === "archive" ? "page" : undefined}>Archives</Link>
        <Link href="/messages/contacts" aria-current={tab === "contacts" ? "page" : undefined}>Contacts</Link>
        <Link href="/messages/ecrire" aria-current={tab === "ecrire" ? "page" : undefined}>Écrire</Link>
      </nav>
      {tab === "ecrire" ? <Writer to={to} /> : tab === "contacts" ? <Contacts /> : /^\d+$/.test(tab) ? <Reader key={tab} id={tab} refresh={refresh} /> : <Box key={tab} box={box} refresh={refresh} />}
    </section>
  );
}

const From = ({ mail }: { mail: Mail }) => (mail.fromGame ? <>du Guildian Express</> : <>{mail.sent ? "à" : "de"} <PlayerLink name={mail.other} /></>);

function Box({ box, refresh }: { box: "inbox" | "archive" | "sent"; refresh: () => Promise<void> }) {
  const [page, setPage] = useState(1);
  const { data, error: loadError, reload } = useApi<Mailbox>(`/api/messages?box=${box}&page=${page}`);
  const { act, busy, error } = useAct(() => Promise.all([reload(), refresh()]));
  if (!data) return <p role={loadError ? "alert" : undefined}>{loadError || "Chargement…"}</p>;
  return (
    <>
      {data.messages.length === 0 && <p>Aucun message.</p>}
      {box === "inbox" && data.messages.length > 0 && (
        <p className="tools">
          <button className="link" disabled={busy} onClick={() => act("POST", "/api/messages/all", { do: "read" })}>Tout marquer comme lu</button>
          <button className="link" disabled={busy} onClick={() => confirm("Placer tous vos messages dans les archives ?") && act("POST", "/api/messages/all", { do: "archive" })}>Tout archiver</button>
        </p>
      )}
      <ul className="topics">
        {data.messages.map((m) => (
          <li key={m.id} className={!m.sent && !m.read ? "unread" : undefined}>
            <div>
              <Link href={`/messages/${m.id}`}>{m.subject}</Link>{!m.sent && !m.read && <small> nouveau</small>}
              <p className="hint"><From mail={m} /></p>
            </div>
            <p className="hint">{longTime(m.at)}</p>
          </li>
        ))}
      </ul>
      <Pager page={data.page} pages={data.pages} onPage={setPage} />
      {error && <p role="alert" className="error">{error}</p>}
    </>
  );
}

/** Contacts du joueur, et sa liste noire. */
function Contacts() {
  const contacts = useApi<Contact[]>("/api/contacts");
  const box = useApi<Mailbox>("/api/messages?box=sent");
  const { act, busy, error } = useAct(() => Promise.all([contacts.reload(), box.reload()]));
  if (!contacts.data || !box.data) return <p role={contacts.error ? "alert" : undefined}>{contacts.error || "Chargement…"}</p>;
  const add = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    if (await act("POST", "/api/contacts", { username: String(new FormData(form).get("name")).trim(), contact: true })) form.reset();
  };
  return (
    <>
      <form className="inline" onSubmit={add}><label>Ajouter un contact : <input name="name" required maxLength={20} autoComplete="off" /></label> <button className="primary" disabled={busy}>Ajouter</button></form>
      {error && <p role="alert" className="error">{error}</p>}
      {contacts.data.length === 0 && <p>Vous n'avez pas encore de contact.</p>}
      <ul className="topics contacts">
        {contacts.data.map((c) => (
          <li key={c.username}>
            <div><img src={avatarUrl(c.avatar, "portrait")} alt="" /> <PlayerLink name={c.username} /> <small>{c.gradeName}</small></div>
            <p className="tools">
              <Link href={`/messages/ecrire/${encodeURIComponent(c.username)}`}>Écrire</Link>
              <button className="link" disabled={busy} onClick={() => act("POST", "/api/contacts", { username: c.username, contact: false })}>Retirer</button>
            </p>
          </li>
        ))}
      </ul>
      {box.data.blocked.length > 0 && (
        <>
          <h2>Liste noire</h2>
          <p>Leurs messages ne vous parviennent plus.</p>
          <ul className="topics">
            {box.data.blocked.map((name) => (
              <li key={name}><PlayerLink name={name} /><button className="link" disabled={busy} onClick={() => act("POST", "/api/blocks", { username: name, blocked: false })}>Débloquer</button></li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function Reader({ id, refresh }: { id: string; refresh: () => Promise<void> }) {
  const { data: mail, error: loadError } = useApi<Mail & { body: string }>(`/api/messages/${id}`);
  const { act, busy, error } = useAct(async () => {});
  const [done, setDone] = useState("");
  // La lecture change le nombre de messages non lus du menu.
  useEffect(() => { if (mail) void refresh(); }, [mail, refresh]);
  if (!mail) return <p role={loadError ? "alert" : undefined}>{loadError || "Chargement…"}</p>;
  const isFromPlayer = !mail.sent && !mail.fromGame && mail.other !== null;
  const report = async () => {
    const reason = askReason();
    if (reason && (await act("POST", `/api/messages/${id}/report`, { reason }))) setDone("Message signalé aux modérateurs.");
  };
  const block = async () => {
    if (confirm(`Ne plus recevoir de messages de ${mail.other} ?`) && (await act("POST", "/api/blocks", { username: mail.other, blocked: true }))) setDone(`Vous ne recevrez plus de messages de ${mail.other}.`);
  };
  return (
    <>
      <h2>{mail.subject}</h2>
      <p className="hint">Message <From mail={mail} />, le {longTime(mail.at)}</p>
      <p className="presentation"><RichText text={mail.body} /></p>
      {error && <p role="alert" className="error">{error}</p>}
      {done && <p role="status">{done}</p>}
      <p className="actions">
        {isFromPlayer && <Link href={`/messages/ecrire/${encodeURIComponent(mail.other!)}`} className="primary">Répondre</Link>}
        <button disabled={busy} onClick={async () => { if (confirm("Supprimer ce message ?") && (await act("DELETE", `/api/messages/${id}`))) navigate(mail.sent ? "/messages/envoyes" : "/messages"); }}>Supprimer</button>
        {!mail.sent && <button disabled={busy} onClick={async () => { if (await act("POST", `/api/messages/${id}/archive`, { archived: !mail.archived })) navigate(mail.archived ? "/messages/archives" : "/messages"); }}>{mail.archived ? "Sortir des archives" : "Archiver"}</button>}
        {isFromPlayer && <><button className="link" disabled={busy} onClick={report}>Signaler</button><button className="link" disabled={busy} onClick={block}>Ajouter à la liste noire</button></>}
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
      <label>Destinataire<input name="to" required maxLength={20} defaultValue={to} autoComplete="off" list="contacts" /></label>
      <datalist id="contacts">{contacts?.map((c) => <option key={c.username} value={c.username} />)}</datalist>
      <label>Sujet<input name="subject" required maxLength={MAX_SUBJECT} /></label>
      <PostFields perks={{ pin: false, stamps: 0, smileys: [], ...perks, colors: [] }} maxLength={MAX_MESSAGE} />
      {error && <p role="alert" className="error">{error}</p>}
      <p><button className="primary" disabled={busy}>Envoyer</button></p>
    </form>
  );
}
