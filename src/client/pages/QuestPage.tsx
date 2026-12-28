import { useState } from "react";
import { api, useApi } from "../api.ts";
import type { QuestList, QuestView } from "../../contract.ts";
import { ItemList } from "../items.tsx";
import { QuestGoals } from "../quests.tsx";
import { useAction, Failure, LoadingPage } from "../requests.tsx";

export function QuestPage({ refresh }: { refresh: () => Promise<void> }) {
  const { data, setData, error: loadError } = useApi<QuestList>("/api/quests");
  const { run, busy, error } = useAction();
  const [open, setOpen] = useState<string | null>(null);
  if (!data) return <LoadingPage error={loadError} />;

  const act = (url: string, body: object) =>
    run(async () => {
      setData(await api<QuestList>("POST", url, body));
      await refresh();
    });
  const abandon = (quest: QuestView) => {
    if (confirm(`Abandonner « ${quest.name} » ? Vos progrès dans cette quête seront perdus.`)) void act("/api/quests/abandon", { quest: quest.id });
  };
  const empty = Math.max(0, data.max - data.quests.length);
  return (
    <section className="quest-board">
      <h1 className="sr-only">Quêtes</h1>
      <div className="quest-panel">
        <Failure text={error} />
        {data.quests.map((q) => {
          const shown = q.current || open === q.id;
          return (
            <article key={q.id}>
              <div className="roll">
                <h2>
                  {q.current ? q.name : <button className="link" aria-expanded={shown} onClick={() => setOpen(shown ? null : q.id)}>{q.name}</button>}
                </h2>
                <p>{q.giver && <><b>{q.giver}</b> - </>}{q.current ? "Quête en cours" : "Quête en pause"}</p>
                <img src={`/skin/icon_quest${q.current ? "Play" : "Pause"}.png`} alt="" />
              </div>
              {shown && (
                <div className="quest-paper">
                  <p>{q.giver && <strong>{q.giver} : </strong>}{q.text}</p>
                  <h3>Vos objectifs :</h3>
                  <QuestGoals quest={q} busy={busy} act={act} />
                  {Object.keys(q.bag).length > 0 && <><h3>Mis de côté pour la quête :</h3><ItemList items={q.bag} /></>}
                  <p className="quest-buttons">
                    {q.canAbandon && <button disabled={busy} title="Abandonner la quête" onClick={() => abandon(q)}><img src="/skin/icon_questGivup.png" alt="Abandonner la quête" /></button>}
                    {q.current
                      ? <button disabled={busy} title="Mettre la quête en pause" onClick={() => act("/api/quests/pause", { quest: q.id })}><img src="/skin/icon_questPause.png" alt="Mettre la quête en pause" /></button>
                      : <button disabled={busy} title="Suivre cette quête" onClick={() => act("/api/quests/follow", { quest: q.id })}><img src="/skin/icon_questPlay.png" alt="Suivre cette quête" /></button>}
                  </p>
                </div>
              )}
            </article>
          );
        })}
        {Array.from({ length: empty }, (_, i) => (
          <div key={i} className="roll">
            <h2>Emplacement vide</h2>
            <p>Disponible pour une quête supplémentaire</p>
          </div>
        ))}
      </div>
    </section>
  );
}
