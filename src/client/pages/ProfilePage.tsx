import { useApi, type Me, type Profile } from "../api.ts";
import { Avatar } from "../Avatar.tsx";
import { formatNumber, ItemIcon } from "../items.tsx";
import { Link } from "../router.tsx";
import { ReputationTable } from "../schools.tsx";

const formatDate = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });

export function ProfilePage({ username, me }: { username: string; me: Me | null }) {
  const { data: profile, error } = useApi<Profile>(`/api/players/${encodeURIComponent(username)}`);

  if (error) return <section className="page"><p role="alert">{error}</p></section>;
  if (!profile) return <section className="page"><p>Chargement…</p></section>;
  const ranks = profile.ranks.filter((r) => r.points > 0);
  return (
    <section className="page profile">
      <Avatar face={profile.avatar} frame="full" alt={`Personnage de ${profile.username}`} />
      <h1>{profile.username}</h1>
      <p>{profile.gradeName}, niveau {profile.grade}{profile.school && `, école ${profile.school}`}</p>
      {profile.schoolClass && <p>Classe <Link href={`/classes/${profile.schoolClass.id}`}>{profile.schoolClass.name}</Link></p>}
      <p className="hint">Alchimiste depuis le {formatDate(profile.since)}</p>
      {me && me.username !== profile.username && <p><Link href={`/messages/ecrire/${encodeURIComponent(profile.username)}`}>Écrire à {profile.username}</Link></p>}
      <dl className="stats">
        <div><dt>Meilleur score</dt><dd>{profile.best === null ? "Aucun" : formatNumber(profile.best)}</dd></div>
        <div><dt>Parties terminées</dt><dd>{formatNumber(profile.games)}</dd></div>
      </dl>
      {ranks.length > 0 && (
        <>
          <h2>Rangs</h2>
          <dl className="ranks">
            {ranks.map((r) => <div key={r.id}><dt>{r.category}</dt><dd>{r.rank}</dd></div>)}
          </dl>
        </>
      )}
      <h2>Réputation</h2>
      <ReputationTable reputations={profile.reputations} />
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
    </section>
  );
}
