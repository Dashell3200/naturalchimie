import { useState } from "react";
import { api, messageOf, useApi, type QuestList } from "../api.ts";
import { ItemList } from "../items.tsx";
import { QuestGoals } from "../quests.tsx";
import { Link } from "../router.tsx";

export function QuestPage({ refresh }: { refresh: () => Promise<void> }) {
  const { data, setData, error, setError } = useApi<QuestList>("/api/quests");
  const [busy, setBusy] = useState(false);
  if (!data) return <section className="page"><p role={error ? "alert" : undefined}>{error || "Chargement…"}</p></section>;

  const act = async (url: string, body: object) => {
    setBusy(true);
    try {
      setData(await api<QuestList>("POST", url, body));
      setError("");
      await refresh();
    } catch (e) {
      setError(messageOf(e));
    }
    setBusy(false);
  };
  return (
    <section className="page wide">
      <h1>Quêtes</h1>
      <p>{data.done} {data.done > 1 ? "quêtes terminées" : "quête terminée"} sur {data.total}. Vous pouvez en garder {data.max} en cours, mais une seule avance à la fois.</p>
      {error && <p role="alert" className="error">{error}</p>}
      {data.quests.length === 0 && <p>Vous ne suivez aucune quête. Les habitants du <Link href="/royaume">royaume</Link> en proposent.</p>}
      {data.quests.map((q) => (
        <article key={q.id} className="quest">
          <h2>{q.name}{!q.current && <small> en pause</small>}</h2>
          <p>{q.text}</p>
          {q.current && <QuestGoals quest={q} busy={busy} act={act} />}
          {Object.keys(q.bag).length > 0 && (
            <div className="quest-bag"><h3>Mis de côté pour la quête</h3><ItemList items={q.bag} /></div>
          )}
          <p className="actions">
            {!q.current && <button disabled={busy} onClick={() => act("/api/quests/follow", { quest: q.id })}>Suivre cette quête</button>}
            {q.canAbandon && (
              <button className="link" disabled={busy} onClick={() => confirm(`Abandonner « ${q.name} » ? Vos progrès dans cette quête seront perdus.`) && act("/api/quests/abandon", { quest: q.id })}>
                Abandonner
              </button>
            )}
          </p>
        </article>
      ))}
    </section>
  );
}
