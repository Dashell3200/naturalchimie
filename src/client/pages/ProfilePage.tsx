import { useState } from "react";
import { MAX_DEDICATION } from "../../community.ts";
import { useApi, type Me, type Profile, type Rank } from "../api.ts";
import { Avatar } from "../Avatar.tsx";
import { RichText, useAct } from "../community.tsx";
import { formatNumber, ItemIcon } from "../items.tsx";
import { Link } from "../router.tsx";
import { ReputationBar } from "../schools.tsx";

const formatDate = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });

/** Éprouvettes du râtelier d'origine, de gauche à droite : position et liquide de chaque catégorie. */
const TUBES: Record<string, { left: number; liquid: number }> = {
  elem: { left: 72, liquid: 0 },
  morph: { left: 141, liquid: 1 },
  cloth: { left: 203, liquid: 2 },
  object: { left: 265, liquid: 3 },
  stupid: { left: 333, liquid: 4 },
};
const FULL_TUBE = 299;

function Tube({ rank }: { rank: Rank }) {
  const { left, liquid } = TUBES[rank.id];
  // Comme à l'origine, un fond de liquide reste visible même sans point.
  const height = 6 + Math.round((170 * Math.min(rank.points, FULL_TUBE)) / FULL_TUBE);
  const text = `${rank.category} : ${rank.rank}, ${formatNumber(rank.points)}${rank.next === null ? "" : ` / ${rank.next}`} points`;
  return (
    <li style={{ left }} title={text}>
      <span className="sr-only">{text}</span>
      <i className="cork" style={{ backgroundImage: `url("/skin/bouchon_${rank.level}.gif")` }} />
      <i className="liquid" style={{ height, backgroundImage: `url("/skin/tube_${liquid}.jpg")` }} />
      <i className="surface" style={{ bottom: Math.max(6, height - 6), backgroundImage: `url("/skin/toptube_${liquid}.png")` }} />
    </li>
  );
}

export function ProfilePage({ username, me, refresh }: { username: string; me: Me | null; refresh: () => Promise<void> }) {
  const { data: profile, error, reload } = useApi<Profile>(`/api/players/${encodeURIComponent(username)}`);
  const [editing, setEditing] = useState(false);
  const { act, busy, error: actError } = useAct(async () => { await Promise.all([reload(), refresh()]); });

  if (error) return <section className="page"><p role="alert">{error}</p></section>;
  if (!profile) return <section className="page"><p>Chargement…</p></section>;
  const isMe = me?.username === profile.username;
  const titles = profile.goals.flatMap((g) => g.won);
  return (
    <section className="profile">
      <div className="user-plate">
        <p className="plate-level" title={`Niveau ${profile.grade}`}><span className="sr-only">Niveau </span>{profile.grade}</p>
        <h1>{profile.username}</h1>
        {profile.schoolClass && <p className="plate-class">membre de <Link href={`/classes/${profile.schoolClass.id}`}>{profile.schoolClass.name}</Link></p>}
        <p className="plate-rank">{profile.gradeName}{profile.title && <small>{profile.title.name}</small>}</p>
        {profile.school && <p className={`plate-school school-${profile.schoolId}`}><img src={`/smileys/${profile.schoolId}.gif`} alt="École" /> {profile.school}</p>}
        <p className="plate-words">
          {profile.dedication ? <RichText text={profile.dedication} /> : isMe && "Aucune dédicace."}{" "}
          {isMe && <button className="link" aria-expanded={editing} onClick={() => setEditing(!editing)}>Modifier</button>}
        </p>
        {me && !isMe && <p className="plate-write"><Link href={`/messages/ecrire/${encodeURIComponent(profile.username)}`}>Écrire à {profile.username}</Link></p>}
        <ul className="tubes" aria-label="Rangs de transmutation">{profile.ranks.map((r) => <Tube key={r.id} rank={r} />)}</ul>
        <div className="plate-reputations">{profile.reputations.map((r) => <ReputationBar key={r.id} school={r.id} {...r} />)}</div>
      </div>

      {editing && (
        <form className="inline dedication" onSubmit={async (event) => {
          event.preventDefault();
          if (await act("POST", "/api/me/dedication", { text: String(new FormData(event.currentTarget).get("text")) })) setEditing(false);
        }}>
          <label>Votre dédicace <input name="text" maxLength={MAX_DEDICATION} defaultValue={profile.dedication ?? ""} autoFocus /></label>
          <button className="primary" disabled={busy}>Enregistrer</button>
        </form>
      )}
      {actError && <p role="alert" className="error">{actError}</p>}

      <ul className="collection" aria-label="Collection">
        {profile.collection.map((c) => <li key={c.id} title={`${c.name}. ${c.description}`}><img src={c.image} alt={c.name} /></li>)}
      </ul>

      <div className="page">
        <div className="profile-facts">
          <Avatar face={profile.avatar} frame="full" alt={`Personnage de ${profile.username}`} />
          <div>
            <p className="hint">Alchimiste depuis le {formatDate(profile.since)}</p>
            <dl className="stats">
              <div><dt>Meilleur score</dt><dd>{profile.best === null ? "Aucun" : formatNumber(profile.best)}</dd></div>
              <div><dt>Parties terminées</dt><dd>{formatNumber(profile.games)}</dd></div>
            </dl>
            {isMe && titles.length > 0 && (
              <p>
                <label>Titre affiché{" "}
                  <select value={profile.title?.id ?? ""} disabled={busy} onChange={(e) => act("POST", "/api/me/title", { title: e.target.value || null })}>
                    <option value="">aucun</option>
                    {titles.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                </label>
              </p>
            )}
          </div>
        </div>
        {profile.goals.length > 0 && (
          <>
            <h2>Titres</h2>
            <ul className="goals">
              {profile.goals.map((g) => (
                <li key={g.name}>
                  <span>{g.name} <b>{formatNumber(g.value)}</b></span>
                  <span>{g.won.map((t) => <strong key={t.id}>{t.name}</strong>)}{isMe && g.next && <small>prochain titre à {formatNumber(g.next)}</small>}</span>
                </li>
              ))}
            </ul>
          </>
        )}
        <h2>Dernières parties</h2>
        {profile.recent.length === 0 ? (
          <p>Aucune partie terminée pour l'instant.</p>
        ) : (
          <ul className="plays">
            {profile.recent.map((p) => (
              <li key={p.id}>
                <ItemIcon id={`Elt(${p.bestElement})`} />
                <strong>{formatNumber(p.score)}</strong>
                <span>{p.place}</span>
                <time dateTime={p.endedAt}>{formatDate(p.endedAt)}</time>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
