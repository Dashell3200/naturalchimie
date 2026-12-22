import { useState, type ReactNode } from "react";
import { api, messageOf, useApi, type Kingdom, type Me } from "../api.ts";
import { formatNumber, ItemIcon, plural } from "../items.tsx";
import { Link } from "../router.tsx";
import { QuestGoals } from "../quests.tsx";
import { ReputationTable } from "../schools.tsx";
import { Energy } from "../Shell.tsx";
import { Scene } from "../Stage.tsx";
import { Conversation, useTalk } from "../Talk.tsx";
import { KingdomMap } from "./KingdomMap.tsx";

const formatTime = (iso: string) => new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });

type ActionProps = { icon: string; children: ReactNode; play?: boolean; title?: string; disabled?: boolean } & ({ href: string } | { onClick: () => void });

/** Bouton en forme de flèche du menu de droite. */
function Action({ icon, children, play = false, title, disabled = false, ...target }: ActionProps) {
  const className = `action${play ? " play" : ""}`;
  const content = <><img src={`/skin/icon_${icon}.png`} alt="" /><span>{children}</span></>;
  return "href" in target && !disabled
    ? <Link href={target.href} className={className}>{content}</Link>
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
  const move = async (to: string) => {
    setMoving(false);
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
  return (
    <section className="kingdom">
      <div className="here">
        <h1 className="sr-only">{place.name}</h1>
        {[error, talk.error].filter(Boolean).map((e) => <p key={e} role="alert" className="error">{e}</p>)}
        {talk.start ? (
          <Conversation start={talk.start} place={place.id} username={me.username} onChange={async () => { await Promise.all([reload(), refresh()]); }} onClose={talk.close} />
        ) : moving ? (
          <>
            <KingdomMap kingdom={kingdom} busy={busy} onMove={move} />
            <div className="ways">
              <h2>Où aller ?</h2>
              <p>
                <Energy me={kingdom} />{" "}
                {plural(energy, "point")} de déplacement sur {maxEnergy}
              </p>
              <ul>
                {kingdom.moves.map((m) => (
                  <li key={m.id}>
                    <button disabled={busy || m.blocked !== null || m.cost > energy} onClick={() => move(m.id)}>
                      {m.name} <small>{m.cost === 0 ? "sans fatigue" : plural(m.cost, "point")}</small>
                    </button>
                    {m.blocked && <small>{m.blocked}</small>}
                  </li>
                ))}
              </ul>
              {energy === 0 && <p className="hint">Vous êtes fatigué. Reposez-vous au dortoir de votre école, buvez une potion de vigueur ou revenez demain.</p>}
            </div>
          </>
        ) : (
          <Scene place={place.id} />
        )}
        <p className={`about school-${school}`}>{place.description}</p>

        {quest && (
          <>
            <h2>Votre quête : {quest.name}</h2>
            <QuestGoals quest={quest} busy={busy} act={actOnQuest} />
          </>
        )}

        {kingdom.enrolments.length > 0 && (
          <>
            <h2>{kingdom.enrolments.length > 1 ? "Portes ouvertes des écoles" : "Inscriptions"}</h2>
            <p>Une école vous permet de gagner de l'expérience, et vous ouvre sa boutique et son dortoir. Audepint et Gemini sont rivales, comme Jeezara et Shang-Kah.</p>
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

        <h2>Votre réputation</h2>
        <ReputationTable reputations={kingdom.reputations} />
      </div>

      <nav className="place-menu" aria-label="Que faire ici ?">
        <div className={`plate school-${school}`}>
          <p className={place.belt ? "magic allowed" : "magic"} title={place.belt ? "Les objets de votre ceinture sont autorisés ici." : "Les objets de votre ceinture sont interdits ici."}>
            objets magiques <i aria-hidden="true" /><span className="sr-only">{place.belt ? "autorisés" : "interdits"}</span>
          </p>
          <p className="plate-name"><img src={`/smileys/${school}.gif`} alt="" /> <span>{place.name}<small>{place.region}, {place.ground}</small></span></p>
        </div>
        {!place.playBlocked && <p className="tube" title="Éléments rares qu'on trouve ici">{place.rareElements.map((id) => <ItemIcon key={id} id={id} />)}</p>}
        <ul>
          <li><Action icon="play" play href="/jouer" disabled={place.playBlocked !== null && !me.activePlay}>{me.activePlay ? "Reprendre" : "Jouer"}</Action>{place.playBlocked && !me.activePlay && <small>{place.playBlocked}</small>}</li>
          {talk.people.map((p) => (
            <li key={p.id} className={p.forQuest ? "for-quest" : undefined}><Action icon="talk" disabled={talk.busy || talk.start !== null} onClick={() => talk.open(p.id)}>{p.name}{p.forQuest && " (quête)"}</Action></li>
          ))}
          {place.cauldron && <li><Action icon="recipe" href="/chaudron">Aller au chaudron</Action></li>}
          {kingdom.shops.map((s) => <li key={s.id}><Action icon="shop" href={`/boutique/${s.id}`} disabled={s.closed !== null}>{s.name}</Action>{s.closed && <small>{s.closed}</small>}</li>)}
          {place.forum && <li><Action icon="talk" href={`/forum/${place.forum}`}>Discuter sur le forum</Action></li>}
          {place.canRest && <li><Action icon="sleep" disabled={busy || energy >= maxEnergy} onClick={() => act("/api/rest")}>Se reposer</Action></li>}
          {kingdom.teleporters.map((t) => (
            <li key={t.id}><Action icon="up" title={t.description} disabled={busy || t.readyAt !== null} onClick={() => act("/api/teleport", { teleporter: t.id })}>{t.name}</Action>{t.readyAt && <small>Prêt à {formatTime(t.readyAt)}</small>}</li>
          ))}
          <li><Action icon="move" disabled={busy || talk.start !== null} onClick={() => setMoving(!moving)}>{moving ? "Rester ici" : "Se déplacer"}</Action></li>
        </ul>
      </nav>
    </section>
  );
}
