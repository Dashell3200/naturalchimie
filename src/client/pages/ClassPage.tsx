import { useState, type FormEvent, type ReactNode } from "react";
import { ALL_RIGHTS, hasRight, MAX_DELEGATES, MAX_PRESENTATION, MIN_MEMBERS, RIGHTS, type Right } from "../../classRights.ts";
import raceData from "../../data/race.json" with { type: "json" };
import { SCHOOLS } from "../../schoolNames.ts";
import { api, messageOf, useApi } from "../api.ts";
import type { ClassLogLine, Me, OwnClass } from "../../contract.ts";
import { Avatar } from "../Avatar.tsx";
import { RaceBanner } from "../classes.tsx";
import { byOrder, formatNumber, itemInfo, plural } from "../items.tsx";
import { Link } from "../router.tsx";
import { Press } from "./PressPage.tsx";
import { Knowledge, Objective, Ranking, ReputationGift, Wheels } from "./ClassRace.tsx";

const TABS = [
  { id: "", name: "Ma classe" },
  { id: "objectif", name: "Objectif" },
  { id: "savoirs", name: "Arbre des savoirs" },
  { id: "rouages", name: "Rouages" },
  { id: "classement", name: "Classement" },
  { id: "coffre", name: "Coffre" },
  { id: "annonces", name: "Petites annonces" },
  { id: "recrutement", name: "Recrutement" },
  { id: "membres", name: "Membres et droits" },
];
/** Lance une action, puis relit la classe. */
type Act = (method: "POST" | "DELETE", url: string, body?: object) => Promise<void>;
type TabProps = { data: OwnClass; me: Me; act: Act; busy: boolean; refresh: () => Promise<void> };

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
  const Tab = { objectif: Objective, savoirs: Knowledge, rouages: Wheels, classement: Ranking, coffre: Chest, annonces: Ads, recrutement: Recruiting, membres: Members }[tab] ?? Home;
  return (
    <section className="page">
      <h1>{data.name}</h1>
      <nav className="tabs" aria-label="Pages de la classe">
        {TABS.map(({ id, name }) => <Link key={id} href={id ? `/classe/${id}` : "/classe"} aria-current={tab === id ? "page" : undefined}>{name}</Link>)}
        <Link href="/classes">Liste des classes</Link>
      </nav>
      {error && <p role="alert" className="error">{error}</p>}
      <Tab data={data} me={me} act={act} busy={busy} refresh={async () => { await reload(); }} />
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
  const gifts = data.log.filter((l) => l.kind === "gold" || l.kind === "reputation");
  return (
    <>
      <div className="chest">
        <h2>Coffre commun</h2>
        <p>Le coffre contient les dons des membres. Il sert pendant la lutte des classes, par exemple pour acheter un joker. Un don ne se reprend pas.</p>
        <dl className="stats"><div><dt>Kubors de la classe</dt><dd>{formatNumber(data.gold)}</dd></div></dl>
        {me.gold > 0 ? (
          <form className="form" onSubmit={give}>
            <label>Votre don, sur {formatNumber(me.gold)} kubors<input name="gold" type="number" required min={1} max={me.gold} /></label>
            <button className="primary" disabled={busy}>Donner</button>
          </form>
        ) : <p className="hint">Vous n'avez pas de kubors à donner.</p>}
        <ReputationGift data={data} act={act} busy={busy} />
      </div>
      <h2>Derniers dons</h2>
      {gifts.length === 0 ? <p>Aucun don récent.</p> : <Log lines={gifts} />}
    </>
  );
}

function Ads({ data, refresh }: TabProps) {
  if (!hasRight(data.rights, "scribe")) return <p>Seuls les délégués et les scribes passent des annonces au nom de la classe.</p>;
  return <Press gold={data.gold} forClass refresh={refresh} />;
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
  reputation: (l, author) => <>{author} a donné {plural(l.details!.points!, "point")} de réputation {l.details!.school === "gu" ? "de la Guilde" : `de l'école ${SCHOOLS[l.details!.school!]}`} au coffre.</>,
  given: (l, author) => (
    <>{author} a donné {listItems(l.details!.given!)} au puits hermétique{l.gold && <>, dont {formatNumber(l.gold)} kubors de bakchich</>}.<Powers ids={l.details!.powers} /></>
  ),
  completed: (l, author) => <>{author} a fini l'objectif {l.details!.level} : la classe gagne {l.details!.prize === "wheel" ? "un rouage" : "un point de savoir"}.<Powers ids={l.details!.powers} /></>,
  learned: (l, author) => <>{author} a placé un point dans « {knowledgeName(l.details!.knowledge!)} », niveau {l.details!.points}.</>,
  joker: (l, author) => <>{author} a acheté un joker pour {formatNumber(l.gold!)} kubors.</>,
  jokerUsed: (_, author) => <>{author} a utilisé un joker.</>,
  action: (l, author) => <>{author} a utilisé « {knowledgeName(l.details!.knowledge!)} »{l.details!.item && <> sur l'ingrédient {itemInfo(l.details!.item).name}</>}.</>,
  ranked: (l) => <>La lutte des classes est finie : votre classe est à la place {l.details!.rank}{l.details!.wheels! > 0 && <> et reçoit {plural(l.details!.wheels!, "rouage")}</>}.</>,
  rewards: (l, author) => <>{author} a choisi ces récompenses : {l.details!.rewards!.join(" ; ")}.</>,
  ad: (l, author) => <>{author} a proposé une petite annonce au journal pour {formatNumber(l.gold!)} kubors.</>,
  awarded: (l, author, target) => <>{author} a donné à {target} : {l.details!.item}.</>,
};
const knowledgeName = (id: string) => raceData.knowledges.find((k) => k.id === id)!.name;
const listItems = (items: Record<string, number>) => Object.keys(items).sort(byOrder).map((id) => `${items[id]} ${itemInfo(id).name}`).join(", ");
const Powers = ({ ids = [] }: { ids?: string[] }) => ids.length > 0 && <small> Savoirs utilisés : {ids.map(knowledgeName).join(", ")}.</small>;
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
