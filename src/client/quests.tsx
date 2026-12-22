import type { QuestView } from "./api.ts";
import { formatNumber, ItemIcon, itemInfo } from "./items.tsx";

type Act = (url: string, body: object) => void;

/** Étapes d'une quête, avec ce qu'il est possible de faire sur place. */
export function QuestGoals({ quest, busy, act }: { quest: QuestView; busy: boolean; act: Act }) {
  return (
    <div className="notebook">
      <ol>
        {quest.goals.map((g) => (
          <li key={g.index} className={g.done ? "done" : undefined}>
            <span>{g.title}{g.done && <span className="sr-only"> (fait)</span>}</span>
            {!g.done && (
              <>
                {g.place && <small>Lieu : {g.place.name}</small>}
                {g.score !== null && <small>Score à atteindre : {formatNumber(g.score)}</small>}
                {g.recipe && <small>Recette au chaudron : {g.recipe.name}{g.recipe.times > 1 && `, ${g.recipe.made} / ${g.recipe.times}`}</small>}
                {g.together && <small>À réunir dans une seule partie</small>}
                {g.gold > 0 && <small>{formatNumber(g.gold)} kubors</small>}
                {g.needs.length > 0 && (
                  <ul className="needs">
                    {g.needs.map((n) => <li key={n.item} title={itemInfo(n.item).name}><ItemIcon id={n.item} /> {n.have} / {n.want}</li>)}
                  </ul>
                )}
                {g.action && quest.current && (
                  <button disabled={busy || !g.action.possible} onClick={() => act("/api/quests/act", { quest: quest.id, goal: g.index })}>{g.action.label}</button>
                )}
              </>
            )}
          </li>
        ))}
      </ol>
      {quest.more && <p className="more">La suite se dévoilera plus tard.</p>}
      {quest.end && (
        <p className="more">
          {quest.end.here
            ? <button disabled={busy} onClick={() => act("/api/quests/finish", { quest: quest.id })}>Terminer la quête</button>
            : <>Tout est fait ! Allez chercher votre récompense : {quest.end.place!.name}.</>}
        </p>
      )}
    </div>
  );
}
