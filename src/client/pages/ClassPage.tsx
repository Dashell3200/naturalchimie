import { useState, type FormEvent, type ReactNode } from "react";
import { ALL_RIGHTS, hasRight, MAX_DELEGATES, MAX_PRESENTATION, MIN_MEMBERS, RIGHTS, type Right } from "../../classRights.ts";
import { api, messageOf, useApi, type ClassLogLine, type Me, type OwnClass } from "../api.ts";
import { Avatar } from "../Avatar.tsx";
import { RaceBanner } from "../classes.tsx";
import { formatNumber } from "../items.tsx";
import { Link } from "../router.tsx";

const TABS = [
  { id: "", name: "Ma classe" },
  { id: "coffre", name: "Coffre" },
  { id: "recrutement", name: "Recrutement" },
  { id: "membres", name: "Membres et droits" },
];
/** Lance une action, puis relit la classe. */
type Act = (method: "POST" | "DELETE", url: string, body?: object) => Promise<void>;
type TabProps = { data: OwnClass; me: Me; act: Act; busy: boolean };

/** Pages réservées aux membres. */
export function ClassPage({ tab, me, refresh }: { tab: string; me: Me; refresh: () => Promise<void> }) {
  const { data, error: loadError, reload } = useApi<OwnClass>("/api/class");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  if (!data) return <section className="page"><p role={loadError ? "alert" : undefined}>{loadError || "Chargement…"}</p></section>;

  const act: Act = async (method, url, body) => {
    setBusy(true);
    setError("");
    try {
      await api(method, url, body);
      // Après un départ, `refresh` ramène à la liste des classes.
      await refresh();
      if (url !== "/api/class/leave") await reload();
    } catch (e) {
      setError(messageOf(e));
    }
    setBusy(false);
  };
  const Tab = { coffre: Chest, recrutement: Recruiting, membres: Members }[tab] ?? Home;
  return (
    <section className="page">
      <h1>{data.name}</h1>
      <nav className="tabs" aria-label="Pages de la classe">
        {TABS.map(({ id, name }) => <Link key={id} href={id ? `/classe/${id}` : "/classe"} aria-current={tab === id ? "page" : undefined}>{name}</Link>)}
        <Link href="/classes">Liste des classes</Link>
      </nav>
      {error && <p role="alert" className="error">{error}</p>}
      <Tab data={data} me={me} act={act} busy={busy} />
    </section>
  );
}

function Home({ data, act, busy }: TabProps) {
  const [editing, setEditing] = useState(false);
  const missing = MIN_MEMBERS - data.members.length;
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await act("POST", "/api/class/presentation", { text: String(new FormData(event.currentTarget).get("text")) });
    setEditing(false);
  };
  return (
    <>
      <RaceBanner race={data.race} />
      <p>{missing > 0 ? `Il vous manque ${missing} membre${missing > 1 ? "s" : ""} pour participer à la lutte des classes.` : `Votre classe compte ${data.members.length} membres et peut participer à la lutte des classes.`}</p>
      <h2>Présentation</h2>
      {editing ? (
        <form className="page" onSubmit={save}>
          <textarea name="text" aria-label="Présentation de la classe" defaultValue={data.presentation} maxLength={MAX_PRESENTATION} autoFocus />
          <p><button className="primary" disabled={busy}>Enregistrer</button> <button type="button" className="link" onClick={() => setEditing(false)}>Annuler</button></p>
        </form>
      ) : (
        <>
          <p className="presentation">{data.presentation || "La présentation de votre classe est encore vide."}</p>
          <p>{hasRight(data.rights, "scribe") && <button onClick={() => setEditing(true)}>Modifier</button>} <Link href={`/classes/${data.id}`}>Voir la page publique</Link></p>
        </>
      )}
      <h2>Historique</h2>
      <Log lines={data.log} />
    </>
  );
}

function Chest({ data, me, act, busy }: TabProps) {
  const give = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    await act("POST", "/api/class/chest", { gold: Number(new FormData(form).get("gold")) });
    form.reset();
  };
  const gifts = data.log.filter((l) => l.kind === "gold");
  return (
    <>
      <div className="chest">
        <h2>Coffre commun</h2>
        <p>Le coffre contient les dons des membres. Il servira pendant la lutte des classes. Un don ne se reprend pas.</p>
        <dl className="stats"><div><dt>Kubors de la classe</dt><dd>{formatNumber(data.gold)}</dd></div></dl>
        {me.gold > 0 ? (
          <form className="form" onSubmit={give}>
            <label>Votre don, sur {formatNumber(me.gold)} kubors<input name="gold" type="number" required min={1} max={me.gold} /></label>
            <button className="primary" disabled={busy}>Donner</button>
          </form>
        ) : <p className="hint">Vous n'avez pas de kubors à donner.</p>}
      </div>
      <h2>Derniers dons</h2>
      {gifts.length === 0 ? <p>Aucun don récent.</p> : <Log lines={gifts} />}
    </>
  );
}

function Recruiting({ data, act, busy }: TabProps) {
  const { applicants } = data;
  if (!applicants) return <p>Seuls les délégués et les chasseurs de têtes gèrent le recrutement.</p>;
  return (
    <>
      <p>Le recrutement est possible pendant la semaine de trêve. Pendant la lutte, seules les classes de moins de {MIN_MEMBERS} membres ou créées il y a moins de 48 heures peuvent recruter.</p>
      <p>Votre recrutement est <strong>{data.recruiting ? "ouvert" : "fermé"}</strong>. <button disabled={busy} onClick={() => act("POST", "/api/class/recruiting", { open: !data.recruiting })}>{data.recruiting ? "Fermer" : "Ouvrir"} le recrutement</button></p>
      {data.recruitingBlocked && <p className="notice">{data.recruitingBlocked}</p>}
      <h2>Candidatures en attente</h2>
      {applicants.length === 0 && <p>Aucune candidature pour le moment.</p>}
      <ul className="applicants">
        {applicants.map((a) => {
          const answer = (accept: boolean) => act("POST", `/api/class/applicants/${encodeURIComponent(a.username)}`, { accept });
          return (
            <li key={a.username}>
              <Avatar face={a.avatar} frame="portrait" alt="" />
              <span><Link href={`/joueur/${encodeURIComponent(a.username)}`}>{a.username}</Link>, niveau {a.grade}</span>
              <button disabled={busy || data.recruitingBlocked !== null} onClick={() => answer(true)}>Accepter</button>
              <button disabled={busy} onClick={() => answer(false)}>Refuser</button>
            </li>
          );
        })}
      </ul>
    </>
  );
}

function Members({ data, me, act, busy }: TabProps) {
  const isDelegate = data.rights.includes("delegate");
  const url = (username: string) => `/api/class/members/${encodeURIComponent(username)}`;
  const toggle = (member: OwnClass["members"][number], right: Right) => {
    const rights = member.rights.includes(right) ? member.rights.filter((r) => r !== right) : [...member.rights, right];
    if (member.username === me.username && right === "delegate" && !confirm("Abandonner votre rôle de délégué ?")) return;
    void act("POST", `${url(member.username)}/rights`, { rights });
  };
  return (
    <>
      <p>{isDelegate ? `Cochez les droits de chacun. Une classe a ${MAX_DELEGATES} délégués au maximum.` : "Seuls les délégués peuvent modifier ces droits."}</p>
      <div className="scroll-x">
        <table className="rights">
          <thead>
            <tr><th>Alchimiste</th>{ALL_RIGHTS.map((r) => <th key={r}><img src={`/skin/class_${r}.gif`} alt={RIGHTS[r].name} title={`${RIGHTS[r].name} : ${RIGHTS[r].description}`} /></th>)}{isDelegate && <th />}</tr>
          </thead>
          <tbody>
            {data.members.map((m) => (
              <tr key={m.username}>
                <td><Link href={`/joueur/${encodeURIComponent(m.username)}`}>{m.username}</Link></td>
                {ALL_RIGHTS.map((r) => (
                  <td key={r}>
                    <input
                      type="checkbox" aria-label={`${m.username} : ${RIGHTS[r].name}`} checked={hasRight(m.rights, r)}
                      disabled={busy || !isDelegate || (r !== "delegate" && m.rights.includes("delegate"))} onChange={() => toggle(m, r)}
                    />
                  </td>
                ))}
                {isDelegate && (
                  <td>{!m.rights.includes("delegate") && <button className="link" disabled={busy} onClick={() => confirm(`Renvoyer ${m.username} de la classe ?`) && act("DELETE", url(m.username))}>Renvoyer</button>}</td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <dl className="rights-legend">
        {ALL_RIGHTS.map((r) => <div key={r}><dt><img src={`/skin/class_${r}.gif`} alt="" /> {RIGHTS[r].name}</dt><dd>{RIGHTS[r].description}</dd></div>)}
      </dl>
      <h2>Quitter la classe</h2>
      <p>{data.members.length === 1 ? "Vous êtes la dernière personne de cette classe : votre départ la supprimera, avec son coffre." : "Vous pouvez changer de classe librement pendant la semaine de trêve. Un départ pendant la lutte impose sept jours d'attente avant d'en rejoindre une autre."}</p>
      <p><button className="danger" disabled={busy} onClick={() => confirm("Quitter définitivement cette classe ?") && act("POST", "/api/class/leave")}>Quitter la classe</button></p>
    </>
  );
}

const LINES: Record<ClassLogLine["kind"], (l: ClassLogLine, author: ReactNode, target: ReactNode) => ReactNode> = {
  created: (_, author) => <>{author} a créé la classe.</>,
  joined: (_, author, target) => <>{target} rejoint la classe. Candidature acceptée par {author}.</>,
  left: (_, author) => <>{author} a quitté la classe.</>,
  fired: (_, author, target) => <>{author} a renvoyé {target} de la classe.</>,
  rights: (_, author, target) => <>{author} a changé les droits de {target}.</>,
  gold: (l, author) => <>{author} a donné {formatNumber(l.gold!)} kubors au coffre.</>,
};
const Name = ({ name }: { name: string | null }) => (name ? <strong>{name}</strong> : <>un ancien joueur</>);

const Log = ({ lines }: { lines: ClassLogLine[] }) => (
  <ul className="class-log">
    {lines.map((l) => (
      <li key={l.id}>
        <span>{LINES[l.kind](l, <Name name={l.author} />, <Name name={l.target} />)}</span>
        <time dateTime={l.at}>{new Date(l.at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}</time>
      </li>
    ))}
  </ul>
);
