import { useState } from "react";
import { APPLICATION_COST } from "../../classRights.ts";
import { api, messageOf, useApi } from "../api.ts";
import type { Me, PublicClass } from "../../contract.ts";
import { Avatar } from "../Avatar.tsx";
import { plural } from "../items.tsx";
import { Link } from "../router.tsx";

/** Page d'une classe, visible par tous les joueurs. */
export function PublicClassPage({ id, me, refresh }: { id: string; me: Me; refresh: () => Promise<void> }) {
  const { data, error: loadError, reload } = useApi<PublicClass>(`/api/classes/${id}`);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  if (!data) return <section className="page"><p role={loadError ? "alert" : undefined}>{loadError || "Chargement…"}</p></section>;

  const apply = async () => {
    setBusy(true);
    setError("");
    try {
      await api("POST", `/api/classes/${id}/apply`);
      setSent(true);
      await Promise.all([reload(), refresh()]);
    } catch (e) {
      setError(messageOf(e));
    }
    setBusy(false);
  };

  return (
    <section className="page">
      <h1>{data.name}</h1>
      <p><span className={`school-mark school-${data.school}`} aria-hidden="true" /> École {data.schoolName}, grade {data.grade}{data.victories > 0 && `, ${plural(data.victories, "lutte")} gagnée${data.victories > 1 ? "s" : ""}`}</p>
      <p className="presentation">{data.presentation || "La présentation de cette classe est encore vide."}</p>
      <h2>Membres</h2>
      <ul className="people-grid">
        {data.members.map((m) => (
          <li key={m.username}>
            <Link href={`/joueur/${encodeURIComponent(m.username)}`}><Avatar face={m.avatar} frame="portrait" alt="" />{m.username}</Link>
            <small>niveau {m.grade}</small>
          </li>
        ))}
      </ul>
      {me.schoolClass?.id !== data.id && (
        <>
          <h2>Rejoindre cette classe</h2>
          {sent ? <p role="status">Votre candidature est envoyée. Vous pouvez l'annuler depuis la <Link href="/classes">liste des classes</Link>.</p>
            : data.applicationBlocked ? <p className="hint">{data.applicationBlocked}</p> : (
              <>
                <p>Un responsable doit accepter votre candidature. S'il refuse, vous reprenez vos kubors.</p>
                <button className="primary" disabled={busy} onClick={apply}>Postuler pour {APPLICATION_COST} kubors</button>
              </>
            )}
          {error && <p role="alert" className="error">{error}</p>}
        </>
      )}
      <p><Link href="/classes">Liste des classes</Link></p>
    </section>
  );
}
