import type { Goal } from "../../engine/goals.ts";
import { formatNumber, ItemIcon } from "../items.tsx";

/** Rappelle ce que la quête demande dans cette partie. */
export function GoalText({ title, goal, chain, have = {} }: { title: string; goal: Goal; chain?: number[]; have?: Record<string, number> }) {
  return (
    <div className="goal">
      <h2>Quête</h2>
      <p>{title}</p>
      {goal.type === "score" && <p>Score à atteindre : <strong>{formatNumber(goal.score)}</strong></p>}
      {goal.type === "chain" && (chain ? <p>Élément {goal.index + 1} de la chaîne à découvrir</p> : <p>Découvrez l'élément {goal.index + 1} de la chaîne alchimique.</p>)}
      {(goal.type === "create" || goal.type === "collect") && (
        <ul className="needs">
          {Object.entries(goal.items).map(([id, n]) => <li key={id} className={(have[id] ?? 0) >= n ? "met" : undefined}><ItemIcon id={id} /> {chain ? `${have[id] ?? 0} / ${n}` : `× ${n}`}</li>)}
        </ul>
      )}
    </div>
  );
}
