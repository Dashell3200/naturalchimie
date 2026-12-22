/** Objectif d'une partie jouée pour une quête. Quand il est atteint, le joueur peut s'arrêter là. */
import { isElement, occupied, type Grid } from "./grid.ts";

export type Goal =
  | { type: "score"; score: number }
  /** Révéler l'élément à cette position de la chaîne, de 0 à 11. */
  | { type: "chain"; index: number }
  /** Avoir ces éléments dans la grille. */
  | { type: "create"; items: Record<string, number> }
  /** Mettre ces objets de côté pendant la partie. */
  | { type: "collect"; items: Record<string, number> };

type Progress = { grid: Grid; score: number; best: number; rewards: Record<string, number>; config: { chain: number[] } };

/** Ce que la partie apporte à l'objectif, sans dépasser ce qui est demandé. */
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
