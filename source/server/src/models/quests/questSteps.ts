/** Shape of quests, and order in which their steps open. */
import { say, type Text } from "@naturalchimie/common/text.ts";
import type { School } from "@naturalchimie/common/schools.ts";
import type { Tx } from "../../core/db.ts";
import { nameOfQuest, parseCondition } from "../world/conditions.ts";
import { readData } from "../world/items.ts";
import type { PlayChanges } from "../world/places.ts";
import type { Quantities } from "@naturalchimie/common/quantities.ts";

type Common = {
  title?: Text;
  /** Hides the following steps until this one is cleared. */
  step?: boolean;
  /** The player must find the place on their own. */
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
    | { type: "use"; items?: Quantities; questItems?: Quantities; gold?: number; questGive?: Quantities; action: Text; text: Text }
    | { type: "message"; action: Text; text: Text; auto?: boolean }
    | { type: "effect"; effect: string; present: boolean }
  );
type QuestReward =
  | { type: "xp" | "gold"; amount: number }
  | { type: "reputation"; school: School; amount: number }
  | { type: "items"; items: Quantities }
  | { type: "recipe"; recipe: string }
  | { type: "randomRecipe"; minWeight: number; maxWeight: number }
  | { type: "pocket" };

/** What changes from one day to the next for a randomly drawn quest. */
export type QuestStory = {
  name: Text;
  begin: { text: Text; give?: Quantities; noEffect?: string };
  end: { text: Text; place?: string; auto?: boolean };
  goals: QuestGoal[];
  rewards: QuestReward[];
};
/** In the data, a step only says whether it has a title of its own. */
type RawGoal = QuestGoal extends infer G ? (G extends QuestGoal ? Omit<G, "title" | "action" | "text"> & { title?: boolean } : never) : never;
type RawQuest = Omit<QuestStory, "name" | "begin" | "end" | "goals"> & {
  begin: Omit<QuestStory["begin"], "text">;
  end: Omit<QuestStory["end"], "text">;
  goals: RawGoal[];
  id: string;
  from: string;
  condition: string | null;
  visible: string | null;
  /** Reserved for the students of this school. */
  school: School | null;
  daily: boolean;
  /** Drawn at random every day. */
  generated: boolean;
  /** Drawn at random, but always under the same name. */
  named?: boolean;
  /** Cannot be abandoned. */
  locked: boolean;
};

export type Progress = {
  /** Numbers of the cleared steps. */
  done: number[];
  /** Items set aside for the quest, outside the inventory. */
  bag: Quantities;
  /** Quantities already gathered, step by step. */
  counts: Record<number, Quantities>;
  /** Scores to beat, set when accepting the quest. */
  scores: Record<number, number>;
  /** Lines already heard, whose effects do not happen again. */
  heard: Record<string, string[]>;
  story?: QuestStory;
};

const optional = (source: string | null) => (source ? parseCondition(source) : null);
/** Adds the keys of its texts to a quest of the data. */
const withTexts = ({ id, begin, end, goals }: RawQuest): Pick<QuestStory, "name" | "begin" | "end" | "goals"> => ({
  name: nameOfQuest(id),
  begin: { ...begin, text: say(`quests.${id}.begin`) },
  end: { ...end, text: say(`quests.${id}.end`) },
  goals: goals.map((goal, i) => {
    const tell = (part: string) => say(`quests.${id}.goal.${i}.${part}`);
    const acts = goal.type === "use" || goal.type === "message";
    return { ...goal, title: goal.title ? tell("title") : undefined, ...(acts && { action: tell("action"), text: tell("text") }) } as QuestGoal;
  }),
});
export const quests = readData<RawQuest[]>("quests").map((q) => ({ ...q, ...withTexts(q), condition: optional(q.condition), visible: optional(q.visible) }));
export type Quest = (typeof quests)[number];
export const questById = new Map(quests.map((q) => [q.id, q]));

const PLAY_GOALS = ["collect", "create", "chain", "score"];
export const isPlayGoal = (g: QuestGoal) => PLAY_GOALS.includes(g.type);
const family = (g: QuestGoal) => (isPlayGoal(g) ? "play" : g.type);
/** An untitled dialogue moves the story forward: what follows waits for it. */
const isBarrier = (g: QuestGoal) => g.step === true || (g.type === "talk" && !g.title);

/** Open steps: the first remaining one, and its neighbours of the same kind, doable in any order. */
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

/** Step number seen by the archive's conditions, where waiting for an effect does not count. */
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
