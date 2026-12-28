import { readPlayer } from "./player.ts";
import type { ReputationGain } from "@naturalchimie/common/contract.ts";
import type { Tx } from "./db.ts";
import type { GameState } from "@naturalchimie/common/engine/game.ts";
import { elements, isQuestObject, itemInfo } from "./items.ts";
import { findPlace, rewardFactors } from "./places.ts";
import { RECIPE_CATEGORIES } from "./ranks.ts";
import { drawRecipes, pickIndex, recipes, type RecipeFilter } from "./recipes.ts";
import { playReputation, type Reputations } from "./schools.ts";
import { reach } from "./counters.ts";
import type { Player } from "./player.ts";
import type { Quantities } from "@naturalchimie/common/quantities.ts";
import { change } from "./wallet.ts";

// Values from Data.hx in the archive.
const ELEMENTS_WON = [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 20, 21, 22, 23, 24, 25, 28];
/**
 * The archive stops at level 15. For the next four, which it names without opening them,
 * each tier requires 1,750 points more than the previous one: the gap between the last two known.
 */
const XP_FOR_GRADE = [0, 80, 80, 160, 250, 320, 400, 520, 670, 760, 890, 1060, 1250, 1875, 2900, 4650, 6400, 8150, 9900, 11650];
const AVERAGE_XP = 4.2;
const AVERAGE_GOLD = 85;
const REFERENCE_SCORE = 40_000;
const MAX_FACTOR = 2.5;

const GRADES = [
  "Profane", "Aspirant", "Brave aspirant", "Aspirant confirmé", "Petit apprenti", "Apprenti", "Grand apprenti", "Presqualchimiste",
  "Alchimiste certifié", "Alchimiste certifié 2e niveau", "Alchimiste certifié 3e niveau", "Alchimiste certifié 4e niveau", "Alchimiste certifié 5e niveau",
  "Professeur", "Professeur des écoles", "Professeur 1er cycle",
  "Professeur 2e cycle", "Professeur 3e cycle", "Professeur supérieur", "Alchimage",
];
export const MAX_GRADE = GRADES.length - 1;
/** Levels that also give a recipe from their school, according to the notes in Data.hx. */
const SCHOOL_RECIPE_GRADES = [17, 19];
/** A school spirit gives one more element per play. */
export const SPIRIT_EFFECTS = ["apav", "gmav", "jzav", "skav"];

/** Number of elements won in each play. */
export const elementsWon = (grade: number) => ELEMENTS_WON[grade];
export const gradeName = (grade: number) => GRADES[grade];
/** Experience to gather to reach the next level, or null at the last level. */
export const xpNeeded = (grade: number): number | null => XP_FOR_GRADE[grade + 1] ?? null;

/**
 * The original calculation was in the lost server code. This one keeps its known reference points:
 * 4.2 points and 85 kubors for 40,000 points, more with a better score, capped at 2.5 times.
 */
const scoreFactor = (score: number) => Math.min(MAX_FACTOR, Math.sqrt(score / REFERENCE_SCORE));
function scoreGains(score: number): { xp: number; gold: number } {
  const factor = scoreFactor(score);
  return { xp: Math.max(1, Math.round(AVERAGE_XP * factor)), gold: Math.max(5, Math.round(AVERAGE_GOLD * factor)) };
}

/** `golden`: the share won by beating the aurifier's score. */
export type Gains = { xp: number; gold: number; golden?: { gold: number; items: Quantities }; items: Quantities; reputation: Partial<Reputations>; standing?: ReputationGain[] };

/** Quest items that the player made themselves with a bottle: they keep them. */
export const HOMEMADE = ["QuestObj(geminishregular)", "QuestObj(milk)", "QuestObj(menthol)"];

/** Draws the rewards of a play: elements unlocked during the play, and items set aside, except those the quest took. */
export function drawGains(state: GameState, forQuest: Quantities, player: Player, placeId: string, bonusElements: number, cup: { counts: boolean; bonus: number } = { counts: false, bonus: 1 }): Gains {
  const factors = rewardFactors(placeId);
  const unlocked = state.config.chain.slice(0, state.best);
  const weights = unlocked.map((id) => Math.round(elements[id].weight * (factors[`Elt(${id})`] ?? 1)));
  const items: Quantities = {};
  const add = (item: string, quantity: number) => (items[item] = (items[item] ?? 0) + quantity);
  for (let i = 0; i < elementsWon(player.grade) + bonusElements; i++) add(`Elt(${unlocked[pickIndex(weights)]})`, 1);
  const collected = state.config.goal?.type === "collect" ? forQuest : {};
  for (const [item, quantity] of Object.entries(state.rewards)) {
    const left = quantity - (collected[item] ?? 0);
    if (left > 0 && itemInfo(item)?.inventory && (!isQuestObject(item) || HOMEMADE.includes(item))) add(item, left);
  }
  const { xp, gold } = scoreGains(state.score);
  const { school } = player;
  // A cup play is always played for one's school.
  return { xp, gold, items, reputation: playReputation(school, cup.counts ? school : findPlace(placeId).school, scoreFactor(state.score) * cup.bonus) };
}

export const knownRecipes = async (tx: Tx, userId: number) =>
  new Set((await tx.query<{ recipe: string }>("SELECT recipe FROM player_recipes WHERE user_id = $1 AND known", [userId])).rows.map((r) => r.recipe));

export async function drawUnknownRecipes(tx: Tx, player: Player, count: number, filter?: RecipeFilter) {
  const known = await knownRecipes(tx, player.user_id);
  return drawRecipes(count, (id) => known.has(id), filter);
}

/** Prepares the recipe choice as soon as the experience is enough to reach the next level. */
export async function prepareGrade(tx: Tx, userId: number): Promise<void> {
  const player = await readPlayer(tx, userId);
  const needed = xpNeeded(player.grade);
  if (needed === null || player.xp < needed || player.grade_choice) return;
  // One recipe per category, as on the original page.
  const options: string[] = [];
  for (const category of RECIPE_CATEGORIES) options.push(...(await drawUnknownRecipes(tx, player, 1, { category })).map((r) => r.id));
  await tx.query("UPDATE players SET grade_choice = $2 WHERE user_id = $1", [userId, options]);
}

/** Recipe the school offers at this level: the first one the player does not have. */
export async function schoolGift(tx: Tx, player: Player, grade: number) {
  if (!SCHOOL_RECIPE_GRADES.includes(grade) || player.school === "gu") return null;
  const known = await knownRecipes(tx, player.user_id);
  return recipes.find((r) => r.school === player.school && r.sources.some((s) => s.way === "school") && !known.has(r.id)) ?? null;
}

export async function learnRecipe(tx: Tx, userId: number, recipe: string): Promise<void> {
  await tx.query(
    `INSERT INTO player_recipes (user_id, recipe, known) VALUES ($1, $2, true)
     ON CONFLICT (user_id, recipe) DO UPDATE SET known = true`,
    [userId, recipe],
  );
  await reach(tx, userId, "rhave", (await knownRecipes(tx, userId)).size);
}

/** Starting kit of a new player: enough to succeed at the first recipe, which the dungeon keeper will give them. */
export async function welcome(tx: Tx, userId: number, dailyTokens: number): Promise<void> {
  await change(tx, userId, { "tokens": dailyTokens, "Elt(0)": 2, "Elt(1)": 2, "Elt(3)": 2 }, "welcome");
}
