import { useState, type FormEvent } from "react";
import { APPLICATION_COST, CREATION_COST, MAX_MEMBERS, MIN_MEMBERS } from "../../classRights.ts";
import { SCHOOLS } from "../../schoolNames.ts";
import { api, messageOf, useApi } from "../api.ts";
import type { ClassList, Me } from "../../contract.ts";
import { RaceBanner } from "../classes.tsx";
import { formatNumber } from "../items.tsx";
import { Link, navigate } from "../router.tsx";

/** Liste des classes, avec la candidature en cours et la création d'une classe. */
export function ClassesPage({ me, refresh }: { me: Me; refresh: () => Promise<void> }) {
  const { data, error: loadError, reload } = useApi<ClassList>("/api/classes");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  if (!data) return <section className="page"><p role={loadError ? "alert" : undefined}>{loadError || "Chargement…"}</p></section>;
  const { application, classes, creationBlocked, race } = data;

  const act = async (action: () => Promise<unknown>, done: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try {
      await action();
      await done();
    } catch (e) {
      setError(messageOf(e));
    }
    setBusy(false);
  };
  const create = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = new FormData(event.currentTarget).get("name");
    void act(() => api("POST", "/api/classes", { name }), async () => {
      await refresh();
      navigate("/classe");
    });
  };
  const close = () => act(() => api("DELETE", "/api/classes/application"), () => Promise.all([reload(), refresh()]));

  return (
    <section className="page">
      <h1>Les classes</h1>
      <p>Une classe réunit des alchimistes d'une même école. À partir de {MIN_MEMBERS} membres, et jusqu'à {MAX_MEMBERS}, elle peut participer à la lutte des classes.</p>
      <RaceBanner race={race} />
      {application && (
        <div className="panel">
          <p>
            {application.refused
              ? <>Votre candidature {application.name ? <>auprès de la classe <strong>{application.name}</strong> a été refusée.</> : "n'est plus valable : la classe a été dissoute."}</>
              : <>Votre candidature auprès de la classe <strong>{application.name}</strong> attend une réponse.</>}
          </p>
          <button disabled={busy} onClick={close}>{application.refused ? "Fermer" : "Annuler ma candidature"} et reprendre mes {APPLICATION_COST} kubors</button>
        </div>
      )}
      {error && <p role="alert" className="error">{error}</p>}
      {classes.length === 0 ? <p>Aucune classe pour l'instant.</p> : (
        <table className="class-list">
          <thead><tr><th>Classe</th><th>École</th><th>Grade</th><th>Membres</th><th>Recrutement</th></tr></thead>
          <tbody>
            {classes.map((c) => (
              <tr key={c.id}>
                <td><Link href={`/classes/${c.id}`}>{c.name}</Link></td>
                <td><span className={`school-mark school-${c.school}`} aria-hidden="true" /> {SCHOOLS[c.school]}</td>
                <td>{c.grade}</td>
                <td>{c.members}</td>
                <td>{c.open ? "Ouvert" : "Fermé"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {!me.schoolClass && (
        <>
          <h2>Créer une classe</h2>
          {creationBlocked ? <p className="hint">{creationBlocked}</p> : (
            <form className="form" onSubmit={create}>
              <label>
                Nom de la classe
                <input name="name" required minLength={5} maxLength={12} />
                <small>5 à 12 caractères. Le nom ne change plus ensuite.</small>
              </label>
              <button className="primary" disabled={busy}>Créer pour {formatNumber(CREATION_COST)} kubors</button>
            </form>
          )}
        </>
      )}
    </section>
  );
}
