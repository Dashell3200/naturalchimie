import { useEffect, useState } from "react";
import { api, messageOf, type Profile } from "../api.ts";
import { elementImage, elementName, formatNumber } from "../elements.ts";

const formatDate = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });

export function ProfilePage({ username }: { username: string }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setProfile(null);
    setError("");
    api<Profile>("GET", `/api/players/${encodeURIComponent(username)}`).then(
      (p) => active && setProfile(p),
      (e) => active && setError(messageOf(e)),
    );
    return () => { active = false; };
  }, [username]);

  if (error) return <section className="panel page"><p role="alert">{error}</p></section>;
  if (!profile) return <section className="panel page"><p>Chargement…</p></section>;
  return (
    <section className="panel page">
      <h1>{profile.username}</h1>
      <p className="hint">Alchimiste depuis le {formatDate(profile.since)}</p>
      <dl className="stats">
        <div><dt>Meilleur score</dt><dd>{profile.best === null ? "Aucun" : formatNumber(profile.best)}</dd></div>
        <div><dt>Parties terminées</dt><dd>{formatNumber(profile.games)}</dd></div>
      </dl>
      <h2>Dernières parties</h2>
      {profile.recent.length === 0 ? (
        <p>Aucune partie terminée pour l'instant.</p>
      ) : (
        <ul className="plays">
          {profile.recent.map((p) => (
            <li key={p.id}>
              <img src={elementImage(p.bestElement)} alt={elementName(p.bestElement)} title={elementName(p.bestElement)} />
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
