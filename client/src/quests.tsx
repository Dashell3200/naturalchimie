import type { QuestView } from "@naturalchimie/common/contract.ts";
import { t } from "./i18n.tsx";
import { ItemIcon, itemInfo } from "./items.tsx";

type Act = (url: string, body: object) => void;

const Mark = ({ done }: { done: boolean }) => <img className="mark" src={`/skin/puce_${done ? "tick" : "fail"}.gif`} alt={t(done ? "world.goalDone" : "world.goalToDo")} />;

/** Steps of a quest, with what can be done on the spot. */
export function QuestGoals({ quest, busy, act }: { quest: QuestView; busy: boolean; act: Act }) {
  return (
    <ul className="quest-goals">
      {quest.goals.map((g) => (
        <li key={g.index} className={g.done ? "done" : undefined}>
          <Mark done={g.done} />
          <p>{g.title}</p>
          {!g.done && (
            <>
              {g.place && <small>{t("world.goalPlace", { place: g.place.name })}</small>}
              {g.score !== null && <small>{t("world.goalScore", { score: g.score })}</small>}
              {g.recipe && <small>{t("world.goalRecipe", { recipe: g.recipe.name, repeated: g.recipe.times > 1 ? "yes" : "no", made: g.recipe.made, times: g.recipe.times })}</small>}
              {g.together && <small>{t("world.goalTogether")}</small>}
              {g.gold > 0 && <small>{t("common.kubors", { count: g.gold })}</small>}
            </>
          )}
          {g.needs.length > 0 && (
            <ul className="needs">
              {g.needs.map((n) => (
                <li key={n.item} title={itemInfo(n.item).name}><ItemIcon id={n.item} /><b>{n.have} / {n.want}{n.have >= n.want && <strong> {t("world.goalNeedMet")}</strong>}</b></li>
              ))}
            </ul>
          )}
          {g.action && quest.current && (
            <button disabled={busy || !g.action.possible} onClick={() => act("/api/quests/act", { quest: quest.id, goal: g.index })}>{g.action.label}</button>
          )}
        </li>
      ))}
      {quest.more && <li><Mark done={false} /><p>{t("world.questContinuesLater")}</p></li>}
      {quest.end?.here && <li><Mark done={false} /><button disabled={busy} onClick={() => act("/api/quests/finish", { quest: quest.id })}>{t("world.validateQuest")}</button></li>}
      {quest.end?.place && !quest.end.here && <li><Mark done={false} /><p>{t("world.returnToValidate", { place: quest.end.place.name })}</p></li>}
    </ul>
  );
}
