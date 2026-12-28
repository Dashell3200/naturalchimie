/** Goal of a play played for a quest. When it is reached, the player can stop there. */
import { isElement, occupied, type Grid } from "./grid.ts";

export type Goal =
  | { type: "score"; score: number }
  /** Reveal the element at this position in the chain, from 0 to 11. */
  | { type: "chain"; index: number }
  /** Have these elements in the grid. */
  | { type: "create"; items: Record<string, number> }
  /** Set these items aside during the play. */
  | { type: "collect"; items: Record<string, number> };

type Progress = { grid: Grid; score: number; best: number; rewards: Record<string, number>; config: { chain: number[] } };

/** What the play contributes to the goal, without exceeding what is asked. */
export function gathered(goal: Goal, state: Progress): Record<string, number> {
  if (goal.type !== "create" && goal.type !== "collect") return {};
  const present: Record<string, number> = goal.type === "collect" ? state.rewards : {};
  if (goal.type === "create") {
    for (const { cell } of occupied(state.grid)) {
      if (!isElement(cell)) continue;
      const id = `Elt(${state.config.chain[cell]})`;
      present[id] = (present[id] ?? 0) + 1;
    }
  }
  return Object.fromEntries(Object.entries(goal.items).map(([id, wanted]) => [id, Math.min(wanted, present[id] ?? 0)]));
}

export function isMet(goal: Goal, state: Progress): boolean {
  if (goal.type === "score") return state.score >= goal.score;
  if (goal.type === "chain") return state.best > goal.index;
  const found = gathered(goal, state);
  return Object.entries(goal.items).every(([id, wanted]) => found[id] >= wanted);
}
