import { useState } from "react";
import { MAX_DEDICATION } from "../../community.ts";
import { useApi } from "../api.ts";
import type { Contact, Me, Profile, Rank, Reputation } from "../../contract.ts";
import { RichText, useAct } from "../community.tsx";
import { formatNumber, plural } from "../items.tsx";
import { Link } from "../router.tsx";
import { LOWEST_RANK, RANK_NAMES } from "../../schoolNames.ts";
import { ReputationBar } from "../schools.tsx";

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

const LevelTip = ({ profile }: { profile: Profile }) => (
  <div className="tip" role="tooltip"><div><p><strong>Niveau {profile.grade} :</strong> {`Vous gagnez ${plural(profile.elementsWon, "élément")} par partie.`}</p></div></div>
);
/** Tous les rangs de réputation, du meilleur au pire, celui du joueur en évidence. */
const RankTip = ({ name: school, rank, points, next }: Reputation) => (
  <div className="tip" role="tooltip"><div>
    <p><strong>{school} :</strong> {formatNumber(points)}{next !== null && ` / ${formatNumber(next)}`} points de réputation</p>
    <ul>
      {RANK_NAMES.map((name, i) => ({ name, value: i + LOWEST_RANK })).reverse().map(({ name, value }) => (
        <li key={name} className={value > 2 ? "high" : value < 0 ? "low" : undefined}>{value} {value === rank ? <strong>{name}</strong> : name}</li>
      ))}
    </ul>
    <p><em>Une réputation élevée avec une école vous donne accès à plus de lieux, de quêtes, d'objets...</em></p>
  </div></div>
);

function ContactButton({ username }: { username: string }) {
  const { data: contacts, reload } = useApi<Contact[]>("/api/contacts");
  const { act, busy, error } = useAct(reload);
  if (!contacts) return null;
  const isContact = contacts.some((c) => c.username === username);
  return <><button className="link" disabled={busy} onClick={() => act("POST", "/api/contacts", { username, contact: !isContact })}>{isContact ? "Retirer de mes contacts" : "Ajouter à mes contacts"}</button>{error && <span role="alert"> {error}</span>}</>;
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
        <div className="plate-level tipped" tabIndex={0}><span className="sr-only">Niveau </span>{profile.grade}<LevelTip profile={profile} /></div>
        <h1>{profile.username}</h1>
        {profile.schoolClass && <p className="plate-class">membre de <Link href={`/classes/${profile.schoolClass.id}`}>{profile.schoolClass.name}</Link></p>}
        <div className="plate-rank tipped">{profile.gradeName}{profile.title && <small>{profile.title.name}</small>}<LevelTip profile={profile} /></div>
        {profile.school && <p className={`plate-school school-${profile.schoolId}`}><img src={`/smileys/${profile.schoolId}.gif`} alt="École" /> {profile.school}</p>}
        <p className="plate-words">
          {profile.dedication ? <RichText text={profile.dedication} /> : isMe && "Aucune dédicace."}{" "}
          {isMe && <button className="link" aria-expanded={editing} onClick={() => setEditing(!editing)}>Modifier</button>}
        </p>
        {me && !isMe && <p className="plate-write"><Link href={`/messages/ecrire/${encodeURIComponent(profile.username)}`}>Écrire à {profile.username}</Link> <ContactButton username={profile.username} /></p>}
        <ul className="tubes" aria-label="Rangs de transmutation">{profile.ranks.map((r) => <Tube key={r.id} rank={r} />)}</ul>
        <div className="plate-reputations">{profile.reputations.map((r) => (
          <div key={r.id} className="tipped" tabIndex={0}>
            <ReputationBar school={r.id} hint={false} {...r} />
            <RankTip {...r} />
          </div>
        ))}</div>
      </div>

      {editing && (
        <form className="dedication" onSubmit={async (event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          const title = String(form.get("title") ?? "") || null;
          if (title !== (profile.title?.id ?? null) && !(await act("POST", "/api/me/title", { title }))) return;
          if (await act("POST", "/api/me/dedication", { text: String(form.get("text")) })) setEditing(false);
        }}>
          <label>Votre dédicace <input name="text" maxLength={MAX_DEDICATION} defaultValue={profile.dedication ?? ""} autoFocus /></label>
          {titles.length > 0 && (
            <label>Titre affiché{" "}
              <select name="title" defaultValue={profile.title?.id ?? ""}>
                <option value="">aucun</option>
                {titles.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </label>
          )}
          <button className="primary" disabled={busy}>Enregistrer</button>
        </form>
      )}
      {actError && <p role="alert" className="error">{actError}</p>}

      <ul className="collection" aria-label="Collection">
        {profile.collection.map((c) => <li key={c.id} title={`${c.name}. ${c.description}`}><img src={c.image} alt={c.name} /></li>)}
      </ul>
    </section>
  );
}
