import { useEffect, useState, type FormEvent } from "react";
import { MAX_MESSAGE, MAX_SUBJECT } from "../../community.ts";
import { useApi, type Mail, type Mailbox } from "../api.ts";
import { askReason, longTime, Pager, PlayerLink, useAct } from "../community.tsx";
import { Link, navigate } from "../router.tsx";

/** Adresses : /messages, /messages/envoyes, /messages/ecrire[/pseudo] et /messages/<numéro>. */
export function MessagesPage({ tab, to, refresh }: { tab: string; to: string; refresh: () => Promise<void> }) {
  const isSent = tab === "envoyes";
  return (
    <section className="page owl-desk mailbox">
      <h1 className="sr-only">Messages</h1>
      <nav className="tabs" aria-label="Vos messages">
        <Link href="/messages" aria-current={tab === "" ? "page" : undefined}>Reçus</Link>
        <Link href="/messages/envoyes" aria-current={isSent ? "page" : undefined}>Envoyés</Link>
        <Link href="/messages/ecrire" aria-current={tab === "ecrire" ? "page" : undefined}>Écrire</Link>
      </nav>
      {tab === "ecrire" ? <Writer to={to} /> : /^\d+$/.test(tab) ? <Reader key={tab} id={tab} refresh={refresh} /> : <Box key={tab} box={isSent ? "sent" : "inbox"} />}
    </section>
  );
}

const From = ({ mail }: { mail: Mail }) => (mail.fromGame ? <>du Guildian Express</> : <>{mail.sent ? "à" : "de"} <PlayerLink name={mail.other} /></>);

function Box({ box }: { box: "inbox" | "sent" }) {
  const [page, setPage] = useState(1);
  const { data, error: loadError, reload } = useApi<Mailbox>(`/api/messages?box=${box}&page=${page}`);
  const { act, busy, error } = useAct(reload);
  if (!data) return <p role={loadError ? "alert" : undefined}>{loadError || "Chargement…"}</p>;
  return (
    <>
      {data.messages.length === 0 && <p>Aucun message.</p>}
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
      {box === "inbox" && data.blocked.length > 0 && (
        <>
          <h2>Joueurs bloqués</h2>
          <p>Leurs messages ne vous parviennent plus.</p>
          <ul className="topics">
            {data.blocked.map((name) => (
              <li key={name}><PlayerLink name={name} /><button className="link" disabled={busy} onClick={() => act("POST", "/api/blocks", { username: name, blocked: false })}>Débloquer</button></li>
            ))}
          </ul>
        </>
      )}
      {error && <p role="alert" className="error">{error}</p>}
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
      <p className="presentation">{mail.body}</p>
      {error && <p role="alert" className="error">{error}</p>}
      {done && <p role="status">{done}</p>}
      <p className="actions">
        {isFromPlayer && <Link href={`/messages/ecrire/${encodeURIComponent(mail.other!)}`} className="primary">Répondre</Link>}
        <button disabled={busy} onClick={async () => { if (confirm("Supprimer ce message ?") && (await act("DELETE", `/api/messages/${id}`))) navigate(mail.sent ? "/messages/envoyes" : "/messages"); }}>Supprimer</button>
        {isFromPlayer && <><button className="link" disabled={busy} onClick={report}>Signaler</button><button className="link" disabled={busy} onClick={block}>Bloquer ce joueur</button></>}
      </p>
    </>
  );
}

function Writer({ to }: { to: string }) {
  const { act, busy, error } = useAct(async () => navigate("/messages/envoyes"));
  const send = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const { to: name, subject, body } = Object.fromEntries(new FormData(event.currentTarget));
    void act("POST", "/api/messages", { to: String(name).trim(), subject, body });
  };
  return (
    <form className="page writer" onSubmit={send}>
      <label>Destinataire<input name="to" required maxLength={20} defaultValue={to} autoComplete="off" /></label>
      <label>Sujet<input name="subject" required maxLength={MAX_SUBJECT} /></label>
      <label>Message<textarea name="body" rows={9} required maxLength={MAX_MESSAGE} /></label>
      {error && <p role="alert" className="error">{error}</p>}
      <p><button className="primary" disabled={busy}>Envoyer</button></p>
    </form>
  );
}
