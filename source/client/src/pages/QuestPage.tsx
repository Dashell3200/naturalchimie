import { useState } from "react";
import { api, useApi } from "../core/api.ts";
import type { QuestList, QuestView } from "../core/answers.ts";
import { t, T } from "../core/i18n.tsx";
import { ItemList } from "../components/items.tsx";
import { QuestGoals } from "../components/quests.tsx";
import { useAction, Failure, LoadingPage } from "../core/requests.tsx";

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
    if (confirm(t("world.abandonConfirm", { quest: quest.name }))) void act("/api/quests/abandon", { quest: quest.id });
  };
  const empty = Math.max(0, data.max - data.quests.length);
  return (
    <section className="quest-board">
      <h1 className="sr-only">{t("world.quests")}</h1>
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
                <p>{q.giver && <><b>{q.giver}</b> - </>}{t(q.current ? "world.questRunning" : "world.questPaused")}</p>
                <img src={`/skin/icon_quest${q.current ? "Play" : "Pause"}.png`} alt="" />
              </div>
              {shown && (
                <div className="quest-paper">
                  <p>{q.giver ? <T id="world.questSpeech" values={{ giver: q.giver, text: q.text }} /> : q.text}</p>
                  <h3>{t("world.yourGoals")}</h3>
                  <QuestGoals quest={q} busy={busy} act={act} />
                  {Object.keys(q.bag).length > 0 && <><h3>{t("world.setAsideForQuest")}</h3><ItemList items={q.bag} /></>}
                  <p className="quest-buttons">
                    {q.canAbandon && <button disabled={busy} title={t("world.abandonQuest")} onClick={() => abandon(q)}><img src="/skin/icon_questGiveUp.png" alt={t("world.abandonQuest")} /></button>}
                    {q.current
                      ? <button disabled={busy} title={t("world.pauseQuest")} onClick={() => act("/api/quests/pause", { quest: q.id })}><img src="/skin/icon_questPause.png" alt={t("world.pauseQuest")} /></button>
                      : <button disabled={busy} title={t("world.followQuest")} onClick={() => act("/api/quests/follow", { quest: q.id })}><img src="/skin/icon_questPlay.png" alt={t("world.followQuest")} /></button>}
                  </p>
                </div>
              )}
            </article>
          );
        })}
        {Array.from({ length: empty }, (_, i) => (
          <div key={i} className="roll">
            <h2>{t("world.emptySlot")}</h2>
            <p>{t("world.emptySlotHint")}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
