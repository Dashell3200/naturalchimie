import type { FormEvent } from "react";
import { SCHOOLS, type School } from "../../schoolNames.ts";
import { useApi } from "../api.ts";
import type { AdminView } from "../../contract.ts";
import { useAct } from "../community.tsx";

/** Pour essayer le jeu chez soi sans attendre ni compter. */
export function AdminPage({ refresh }: { refresh: () => Promise<void> }) {
  const { data, error: loadError, reload } = useApi<AdminView>("/api/admin");
  const { act, busy, error } = useAct(async () => { await Promise.all([reload(), refresh()]); });
  if (!data) return <section className="page"><p role={loadError ? "alert" : undefined}>{loadError || "Chargement…"}</p></section>;

  /** Envoie les champs du formulaire ; les nombres restent des nombres. */
  const send = (url: string, numbers: string[] = []) => (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const values = Object.fromEntries([...new FormData(event.currentTarget)].map(([k, v]) => [k, numbers.includes(k) ? Number(v) : v]));
    void act("POST", url, values);
  };
  return (
    <section className="page">
      <h1>Mode admin</h1>
      <p>Une fois activé, il vous donne des points de déplacement, des pyrams, des kubors, des ingrédients et des objets magiques sans limite. Ils se rechargent à chaque action.</p>
      {error && <p role="alert" className="error">{error}</p>}
      <p><button className="primary" disabled={busy} onClick={() => act("POST", "/api/admin", { on: !data.on })}>{data.on ? "Désactiver" : "Activer"} le mode admin</button></p>
      {data.on && (
        <>
          <form className="tools" onSubmit={send("/api/admin/grade", ["grade"])}>
            <label>Niveau <input key={data.grade} name="grade" type="number" min={0} max={data.maxGrade} defaultValue={data.grade} required /></label>
            <button disabled={busy}>Changer de niveau</button>
          </form>
          <form className="tools" onSubmit={send("/api/admin/place")}>
            <label>Lieu{" "}
              <select key={data.place} name="place" defaultValue={data.place}>{data.places.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
            </label>
            <button disabled={busy}>S'y rendre</button>
          </form>
          {(Object.entries(data.reputations) as [School, number][]).map(([id, points]) => (
            <form key={id} className="tools" onSubmit={send("/api/admin/reputation", ["points"])}>
              <input type="hidden" name="school" value={id} />
              <label>Réputation, {SCHOOLS[id]} <input key={points} name="points" type="number" min={-200} max={data.maxReputation} defaultValue={points} required /></label>
              <button disabled={busy}>Changer</button>
            </form>
          ))}
          <p className="tools">
            <button disabled={busy} onClick={() => act("POST", "/api/admin/recipes")}>Apprendre toutes les recettes</button>
            <button disabled={busy} onClick={() => act("POST", "/api/admin/quest")}>Remplir les étapes de la quête suivie</button>
          </p>
          <p className="hint">Désactiver ce mode ne reprend pas ce que vous avez déjà reçu.</p>
        </>
      )}
    </section>
  );
}
