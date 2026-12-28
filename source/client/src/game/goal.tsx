import type { Goal } from "@naturalchimie/common/engine/goals.ts";
import { t, T } from "../core/i18n.tsx";
import { ItemIcon } from "../components/items.tsx";

/** Recalls what the quest asks for in this play. */
export function GoalText({ title, goal, have }: { title: string; goal: Goal; have: Record<string, number> }) {
  return (
    <div className="goal">
      <h2>{t("game.quest")}</h2>
      <p>{title}</p>
      {goal.type === "score" && <p><T id="game.scoreToReach" values={{ score: goal.score }} /></p>}
      {goal.type === "chain" && <p>{t("game.elementToDiscover", { index: goal.index + 1 })}</p>}
      {(goal.type === "create" || goal.type === "collect") && (
        <ul className="needs">
          {Object.entries(goal.items).map(([id, n]) => <li key={id} className={(have[id] ?? 0) >= n ? "met" : undefined}><ItemIcon id={id} /> {have[id] ?? 0} / {n}</li>)}
        </ul>
      )}
    </div>
  );
}
