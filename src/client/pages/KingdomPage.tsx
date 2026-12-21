import { useState } from "react";
import { api, messageOf, useApi, type Kingdom } from "../api.ts";
import { formatNumber, ItemIcon, plural } from "../items.tsx";
import { Link } from "../router.tsx";
import { ReputationTable } from "../schools.tsx";
import { KingdomMap } from "./KingdomMap.tsx";

const formatTime = (iso: string) => new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });

export function KingdomPage({ refresh }: { refresh: () => Promise<void> }) {
  const { data: kingdom, setData: setKingdom, error, setError } = useApi<Kingdom>("/api/kingdom");
  const [busy, setBusy] = useState(false);

  if (!kingdom) return <section className="panel page"><p role={error ? "alert" : undefined}>{error || "Chargement…"}</p></section>;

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
  const leave = () => {
    const { school, cost } = kingdom.leaving!;
    if (confirm(`Quitter ${school} pour ${formatNumber(cost)} kubors ? Vous perdrez aussi 15 % de votre réputation auprès de cette école.`)) void act("/api/school/leave");
  };

  const { place, energy, maxEnergy } = kingdom;
  return (
    <section className="kingdom">
      <div className="panel">
        <KingdomMap kingdom={kingdom} busy={busy} onMove={(to) => act("/api/move", { to })} />
        <div className="ways">
          <h2>Où aller ?</h2>
          <p>
            <span className="energy" aria-hidden="true">{Array.from({ length: maxEnergy }, (_, i) => <i key={i} className={i < energy ? "full" : ""} />)}</span>{" "}
            {plural(energy, "point")} de déplacement sur {maxEnergy}
          </p>
          <ul>
            {kingdom.moves.map((m) => (
              <li key={m.id}>
                <button disabled={busy || m.blocked !== null || m.cost > energy} onClick={() => act("/api/move", { to: m.id })}>
                  {m.name} <small>{m.cost === 0 ? "sans fatigue" : plural(m.cost, "point")}</small>
                </button>
                {m.blocked && <small>{m.blocked}</small>}
              </li>
            ))}
          </ul>
          {energy === 0 && <p className="hint">Vous êtes fatigué. Reposez-vous au dortoir de votre école, buvez une potion de vigueur ou revenez demain.</p>}
        </div>
      </div>

      <div className="panel here">
        <h1>{place.name}</h1>
        <p className="hint">{place.region}, {place.ground}</p>
        {error && <p role="alert" className="error">{error}</p>}
        <p>{place.description}</p>

        <div className="actions">
          {place.playBlocked ? <p className="hint">{place.playBlocked}</p> : <Link href="/" className="primary">Jouer ici</Link>}
          {place.cauldron && <Link href="/chaudron" className="primary">Aller au chaudron</Link>}
          {place.canRest && <button className="primary" disabled={busy || energy >= maxEnergy} onClick={() => act("/api/rest")}>Se reposer</button>}
        </div>
        {!place.playBlocked && (
          <div className="rare">
            <span>Éléments rares :</span>
            {place.rareElements.map((id) => <ItemIcon key={id} id={id} />)}
            <span className="hint">{place.belt ? "Ceinture autorisée" : "Ceinture interdite"}</span>
          </div>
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

        <h2>Boutiques</h2>
        <ul className="choices">
          {kingdom.shops.map((s) => (
            <li key={s.id}>{s.closed ? <><span>{s.name}</span><small>{s.closed}</small></> : <Link href={`/boutique/${s.id}`}>{s.name}</Link>}</li>
          ))}
        </ul>

        {kingdom.teleporters.length > 0 && (
          <>
            <h2>Téléporteurs</h2>
            <ul className="choices">
              {kingdom.teleporters.map((t) => (
                <li key={t.id}>
                  <button disabled={busy || t.readyAt !== null} title={t.description} onClick={() => act("/api/teleport", { teleporter: t.id })}>{t.name}</button>
                  {t.readyAt && <small>Prêt à {formatTime(t.readyAt)}</small>}
                </li>
              ))}
            </ul>
          </>
        )}

        <h2>Votre réputation</h2>
        <ReputationTable reputations={kingdom.reputations} />
      </div>
    </section>
  );
}
