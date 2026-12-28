import { useState, type ReactNode } from "react";
import { api, messageOf, useApi } from "../api.ts";
import type { Kingdom, Me } from "../../contract.ts";
import { formatNumber, ItemIcon } from "../items.tsx";
import { Link } from "../router.tsx";
import { Scene } from "../Stage.tsx";
import { Conversation, useTalk } from "../Talk.tsx";
import { CauldronRoom } from "./CauldronRoom.tsx";
import { KingdomMap } from "./KingdomMap.tsx";

/** On y écrit pour le journal, et on y retrouve ses anciens numéros. */
const NEWSPAPER_PLACE = "guexpr";
/** Le puits hermétique de la lutte des classes s'y trouve. */
const WELL_PLACE = "kirvie";
const QUEST_TIP = "Action à réaliser pour continuer votre quête actuelle.";

type ActionProps = { icon: string; children: ReactNode; kind?: "play" | "quest"; title?: string; disabled?: boolean } & ({ href: string } | { onClick: () => void });

/** Bouton en forme de flèche du menu de droite. */
export function Action({ icon, children, kind, title, disabled = false, ...target }: ActionProps) {
  const className = `action${kind ? ` ${kind}` : ""}`;
  const content = <><img src={`/skin/icon_${icon}.png`} alt="" /><span>{children}</span></>;
  return "href" in target && !disabled
    ? <Link href={target.href} className={className} title={title}>{content}</Link>
    : <button className={className} title={title} disabled={disabled} onClick={"onClick" in target ? target.onClick : undefined}>{content}</button>;
}

export function KingdomPage({ me, refresh, showMap }: { me: Me; refresh: () => Promise<void>; showMap: boolean }) {
  const { data: kingdom, setData: setKingdom, error, setError, reload } = useApi<Kingdom>("/api/kingdom");
  const [busy, setBusy] = useState(false);
  const [moving, setMoving] = useState(showMap);
  const talk = useTalk(kingdom);

  if (!kingdom) return <section className="page"><p role={error ? "alert" : undefined}>{error || "Chargement…"}</p></section>;

  const act = async (url: string, body?: object) => {
    setBusy(true);
    try {
      setKingdom(await api<Kingdom>("POST", url, body));
      setError("");
      await refresh();
    } catch (e) {
      setError(messageOf(e));
    }
    setBusy(false);
  };
  /** `drink` : boit d'abord une potion de vigueur. */
  const move = async (to: string, drink: boolean) => {
    setMoving(false);
    try {
      if (drink) await api("POST", "/api/items/use", { item: "Pa" });
    } catch (e) {
      return setError(messageOf(e));
    }
    await act("/api/move", { to });
  };
  const leave = () => {
    const { school, cost } = kingdom.leaving!;
    if (confirm(`Quitter ${school} pour ${formatNumber(cost)} kubors ? Vous perdrez aussi 15 % de votre réputation auprès de cette école.`)) void act("/api/school/leave");
  };

  /** Agit sur la quête, puis relit le royaume : la suite se passe souvent sur place. */
  const actOnQuest = async (url: string, body: object) => {
    setBusy(true);
    try {
      await api("POST", url, body);
      setError("");
    } catch (e) {
      setError(messageOf(e));
    }
    await Promise.all([reload(), refresh()]);
    setBusy(false);
  };

  const { place, energy, maxEnergy, quest } = kingdom;
  const school = kingdom.map.find((p) => p.id === place.id)?.school ?? "gu";
  const cover = talk.start ? (
    <Conversation start={talk.start} place={place.id} username={me.username} onChange={async () => { await Promise.all([reload(), refresh()]); }} onClose={talk.close} />
  ) : moving ? (
    <KingdomMap kingdom={kingdom} avatar={me.avatar} busy={busy} onMove={move} onVisit={(dialog) => { setMoving(false); void talk.open(dialog); }} onTeleport={(teleporter) => { setMoving(false); void act("/api/teleport", { teleporter }); }} onClose={() => setMoving(false)} />
  ) : null;
  /** La page autour de l'image du lieu, avec le grimoire tout en bas dans la salle des chaudrons. */
  const layout = (stage: ReactNode, book: ReactNode) => (
    <section className="kingdom">
      <div className="here">
        <h1 className="sr-only">{place.name}</h1>
        {[error, talk.error].filter(Boolean).map((e) => <p key={e} role="alert" className="error">{e}</p>)}
        {stage}
        <p className={`about school-${school}`}>{place.description}</p>

        {kingdom.enrolments.length > 0 && (
          <>
            <h2>{kingdom.enrolments.length > 1 ? "Portes ouvertes des écoles" : "Inscriptions"}</h2>
            <p>Une école vous ouvre sa boutique, son dortoir et ses quêtes. Audepint et Gemini sont rivales, comme Jeezara et Shang-Kah.</p>
            <ul className="choices">
              {kingdom.enrolments.map((e) => (
                <li key={e.id}>
                  <button disabled={busy || e.blocked !== null} onClick={() => act("/api/school/join", { school: e.id })}>
                    <span className={`school-mark school-${e.id}`} aria-hidden="true" /> Rejoindre {e.name}
                  </button>
                  {e.blocked && <small>{e.blocked}</small>}
                </li>
              ))}
            </ul>
          </>
        )}
        {kingdom.leaving && (
          <p><button className="danger" disabled={busy} onClick={leave}>Quitter {kingdom.leaving.school} ({formatNumber(kingdom.leaving.cost)} kubors)</button></p>
        )}
      </div>

      <nav className="place-menu" aria-label="Que faire ici ?">
        <div className={`plate school-${school}`}>
          <p className={place.belt ? "magic allowed" : "magic"} title={place.belt ? "Les objets de votre ceinture sont autorisés ici." : "Les objets de votre ceinture sont interdits ici."}>
            objets magiques <i aria-hidden="true" /><span className="sr-only">{place.belt ? "autorisés" : "interdits"}</span>
          </p>
          <p className="plate-name"><img src={`/smileys/${school}.gif`} alt="" /> <span title={`${place.region}, ${place.ground}`}>{place.name}</span></p>
        </div>
        {!place.playBlocked && <p className="tube" title="Éléments rares qu'on trouve ici">{place.rareElements.map((id, i) => (id ? <ItemIcon key={i} id={id} /> : <span key={i} className="item-icon"><img src="/elements/unknown.png" alt="Élément rare à découvrir" /></span>))}</p>}
        <ul>
          <li><Action icon="play" kind="play" href="/jouer" title={me.activePlay ? undefined : "Une partie coûte un pyram."} disabled={place.playBlocked !== null && !me.activePlay}>{me.activePlay ? "Reprendre" : "Jouer"}</Action>{place.playBlocked && !me.activePlay ? <small>{place.playBlocked}</small> : me.isCup && <small>Une partie ici compte pour la <Link href="/journal">Coupe des écoles</Link>.</small>}</li>
          <li><Action icon="move" disabled={busy || talk.start !== null} onClick={() => setMoving(!moving)}>{moving ? "Rester ici" : "Se déplacer"}</Action></li>
          {!place.playBlocked && <li><Action icon="rank" href={`/journal/classement/${place.id}`} title="Voir le classement du lieu">Classement</Action></li>}
          {talk.people.map((p) => (
            <li key={p.id} className={p.forQuest ? "for-quest" : undefined}><Action icon="talk" disabled={talk.busy || talk.start !== null} onClick={() => talk.open(p.id)}>{p.name}{p.forQuest && " (quête)"}</Action></li>
          ))}
          {quest?.end?.here && <li><Action icon="quest" kind="quest" title={QUEST_TIP} disabled={busy} onClick={() => actOnQuest("/api/quests/finish", { quest: quest.id })}>Valider la quête</Action></li>}
          {quest?.goals.map((g) => g.action && (
            <li key={g.index}>
              <Action icon="quest" kind="quest" title={QUEST_TIP} disabled={busy || !g.action.possible} onClick={() => actOnQuest("/api/quests/act", { quest: quest.id, goal: g.index })}>{g.action.label}</Action>
              {!g.action.possible && <small>Il vous manque de quoi le faire : <Link href="/quete">voir la quête</Link>.</small>}
            </li>
          ))}
          {kingdom.shops.map((s) => <li key={s.id}><Action icon="shop" href={`/boutique/${s.id}`} disabled={s.closed !== null}>{s.name}</Action>{s.closed && <small>{s.closed}</small>}</li>)}
          {place.forum && <li><Action icon="talk" href={`/forum/${place.forum}`}>Discuter sur le forum</Action></li>}
          {place.id === NEWSPAPER_PLACE && <li><Action icon="talk" href="/redaction">Articles et petites annonces</Action></li>}
          {place.id === NEWSPAPER_PLACE && <li><Action icon="rank" href="/journal/archives">Archives du journal</Action></li>}
          {place.id === WELL_PLACE && <li><Action icon="down" href="/puits">Descendre au puits hermétique</Action></li>}
          {place.canRest && <li><Action icon="sleep" disabled={busy || energy >= maxEnergy} onClick={() => act("/api/rest")}>Se reposer</Action></li>}
        </ul>
      </nav>
      {book && <div className="room-book">{book}</div>}
    </section>
  );
  return place.cauldron
    ? <CauldronRoom me={me} refresh={async () => { await Promise.all([reload(), refresh()]); }} cover={cover}>{layout}</CauldronRoom>
    : layout(cover ?? <Scene place={place.id} />, null);
}
