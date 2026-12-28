/** Forme des quêtes, et ordre dans lequel leurs étapes s'ouvrent. */
import type { Tx } from "./db.ts";
import { parseCondition } from "./conditions.ts";
import { readData } from "./items.ts";
import type { PlayChanges } from "./places.ts";
import type { School } from "./schools.ts";
import type { Quantities } from "../quantities.ts";

type Common = {
  title?: string;
  /** Cache les étapes suivantes tant que celle-ci n'est pas franchie. */
  step?: boolean;
  /** Le joueur doit trouver le lieu tout seul. */
  secret?: boolean;
  place?: string;
};
export type QuestGoal = Common &
  (
    | { type: "talk"; dialog: string }
    | { type: "collect"; items: Quantities; play?: PlayChanges }
    | { type: "create"; items: Quantities; together?: boolean; play?: PlayChanges }
    | { type: "chain"; index: number; play?: PlayChanges }
    | { type: "score"; ratio: number; play?: PlayChanges }
    | { type: "cauldron"; recipe: string; times: number; lent?: boolean; collect?: boolean }
    | { type: "transmute"; items: Quantities }
    | { type: "use"; items?: Quantities; questItems?: Quantities; gold?: number; questGive?: Quantities; action: string; text: string }
    | { type: "message"; action: string; text: string; auto?: boolean }
    | { type: "effect"; effect: string; present: boolean }
  );
export type QuestReward =
  | { type: "xp" | "gold"; amount: number }
  | { type: "reputation"; school: School; amount: number }
  | { type: "items"; items: Quantities }
  | { type: "recipe"; recipe: string }
  | { type: "randomRecipe"; minWeight: number; maxWeight: number }
  | { type: "pocket" };

/** Ce qui change d'un jour à l'autre pour une quête tirée au sort. */
export type QuestStory = {
  name: string;
  begin: { text: string; give?: Quantities; noEffect?: string };
  end: { text: string; place?: string; auto?: boolean };
  goals: QuestGoal[];
  rewards: QuestReward[];
};
type RawQuest = QuestStory & {
  id: string;
  from: string;
  condition: string | null;
  visible: string | null;
  /** Réservée aux élèves de cette école. */
  school: School | null;
  daily: boolean;
  /** Tirée au sort chaque jour. */
  generated: boolean;
  /** Ne peut pas être abandonnée. */
  locked: boolean;
};

export type Progress = {
  /** Numéros des étapes franchies. */
  done: number[];
  /** Objets mis de côté pour la quête, hors de l'inventaire. */
  bag: Quantities;
  /** Quantités déjà réunies, étape par étape. */
  counts: Record<number, Quantities>;
  /** Scores à battre, fixés en acceptant la quête. */
  scores: Record<number, number>;
  /** Répliques déjà entendues, dont les effets ne reviennent pas. */
  heard: Record<string, string[]>;
  story?: QuestStory;
};

const optional = (source: string | null) => (source ? parseCondition(source) : null);
export const quests = readData<RawQuest[]>("quests").map((q) => ({ ...q, condition: optional(q.condition), visible: optional(q.visible) }));
export type Quest = (typeof quests)[number];
export const questById = new Map(quests.map((q) => [q.id, q]));

const PLAY_GOALS = ["collect", "create", "chain", "score"];
export const isPlayGoal = (g: QuestGoal) => PLAY_GOALS.includes(g.type);
const family = (g: QuestGoal) => (isPlayGoal(g) ? "play" : g.type);
/** Un dialogue sans titre fait avancer l'histoire : la suite l'attend. */
const isBarrier = (g: QuestGoal) => g.step === true || (g.type === "talk" && !g.title);

/** Étapes ouvertes : la première qui reste, et ses voisines de même nature, faisables dans n'importe quel ordre. */
export function openGoals(goals: QuestGoal[], done: number[]): number[] {
  const open: number[] = [];
  for (const [i, goal] of goals.entries()) {
    if (done.includes(i)) continue;
    if (open.length && family(goal) !== family(goals[open[0]])) break;
    open.push(i);
    if (isBarrier(goal)) break;
  }
  return open;
}

/** Numéro d'étape vu par les conditions de l'archive, où attendre un effet ne compte pas. */
function stepNumber(goals: QuestGoal[], done: number[]): number {
  const [first = goals.length] = openGoals(goals, done);
  return goals.slice(0, first).filter((g) => g.type !== "effect").length;
}

export async function readCurrentStep(tx: Tx, userId: number) {
  const { rows: [row] } = await tx.query<{ quest: string; progress: Progress }>("SELECT quest, progress FROM player_quests WHERE user_id = $1 AND current", [userId]);
  if (!row) return null;
  const { goals } = row.progress.story ?? questById.get(row.quest)!;
  return { id: row.quest, step: stepNumber(goals, row.progress.done), bag: row.progress.bag };
}
