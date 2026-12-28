import type { QuestView } from "../contract.ts";
import { formatNumber, ItemIcon, itemInfo } from "./items.tsx";

type Act = (url: string, body: object) => void;

const Mark = ({ done }: { done: boolean }) => <img className="mark" src={`/skin/puce_${done ? "tick" : "fail"}.gif`} alt={done ? "Fait :" : "À faire :"} />;

/** Étapes d'une quête, avec ce qu'il est possible de faire sur place. */
export function QuestGoals({ quest, busy, act }: { quest: QuestView; busy: boolean; act: Act }) {
  return (
    <ul className="quest-goals">
      {quest.goals.map((g) => (
        <li key={g.index} className={g.done ? "done" : undefined}>
          <Mark done={g.done} />
          <p>{g.title}</p>
          {!g.done && (
            <>
              {g.place && <small>Lieu : {g.place.name}</small>}
              {g.score !== null && <small>Score à atteindre : {formatNumber(g.score)}</small>}
              {g.recipe && <small>Recette au chaudron : {g.recipe.name}{g.recipe.times > 1 && `, ${g.recipe.made} / ${g.recipe.times}`}</small>}
              {g.together && <small>À réunir dans une seule partie</small>}
              {g.gold > 0 && <small>{formatNumber(g.gold)} kubors</small>}
            </>
          )}
          {g.needs.length > 0 && (
            <ul className="needs">
              {g.needs.map((n) => (
                <li key={n.item} title={itemInfo(n.item).name}><ItemIcon id={n.item} /><b>{n.have} / {n.want}{n.have >= n.want && <strong> ok !</strong>}</b></li>
              ))}
            </ul>
          )}
          {g.action && quest.current && (
            <button disabled={busy || !g.action.possible} onClick={() => act("/api/quests/act", { quest: quest.id, goal: g.index })}>{g.action.label}</button>
          )}
        </li>
      ))}
      {quest.more && <li><Mark done={false} /><p>La suite se dévoilera plus tard.</p></li>}
      {quest.end?.here && <li><Mark done={false} /><button disabled={busy} onClick={() => act("/api/quests/finish", { quest: quest.id })}>Valider la quête</button></li>}
      {quest.end?.place && !quest.end.here && <li><Mark done={false} /><p>Retourner valider la quête à : {quest.end.place.name}</p></li>}
    </ul>
  );
}
