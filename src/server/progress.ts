import type { ReputationGain } from "../contract.ts";
import type { Tx } from "./db.ts";
import type { GameState } from "../engine/game.ts";
import { elements, isQuestObject, itemInfo } from "./items.ts";
import { findPlace, rewardFactors } from "./places.ts";
import { RECIPE_CATEGORIES } from "./ranks.ts";
import { drawRecipes, pickIndex, recipes, type RecipeFilter } from "./recipes.ts";
import { playReputation, type Reputations } from "./schools.ts";
import { reach } from "./counters.ts";
import type { Player } from "./player.ts";
import type { Quantities } from "../quantities.ts";
import { change } from "./wallet.ts";

// Valeurs de Data.hx dans l'archive.
const ELEMENTS_WON = [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 20, 21, 22, 23, 24, 25, 28];
/**
 * L'archive s'arrête au niveau 15. Pour les quatre suivants, qu'elle nomme sans les ouvrir,
 * chaque palier demande 1 750 points de plus que le précédent : l'écart entre les deux derniers connus.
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
/** Niveaux qui donnent en plus une recette de son école, d'après les notes de Data.hx. */
const SCHOOL_RECIPE_GRADES = [17, 19];
/** Un esprit d'école donne un élément de plus par partie. */
export const SPIRIT_EFFECTS = ["apav", "gmav", "jzav", "skav"];

/** Nombre d'éléments gagnés à chaque partie. */
export const elementsWon = (grade: number) => ELEMENTS_WON[grade];
export const gradeName = (grade: number) => GRADES[grade];
/** Expérience à réunir pour passer au niveau suivant, ou null au dernier niveau. */
export const xpNeeded = (grade: number): number | null => XP_FOR_GRADE[grade + 1] ?? null;

/**
 * Le calcul d'origine était dans le code perdu du serveur. Celui-ci en garde les repères connus :
 * 4,2 points et 85 kubors pour 40 000 points, plus avec un meilleur score, avec un plafond à 2,5 fois.
 */
export const scoreFactor = (score: number) => Math.min(MAX_FACTOR, Math.sqrt(score / REFERENCE_SCORE));
export function scoreGains(score: number): { xp: number; gold: number } {
  const factor = scoreFactor(score);
  return { xp: Math.max(1, Math.round(AVERAGE_XP * factor)), gold: Math.max(5, Math.round(AVERAGE_GOLD * factor)) };
}

/** `golden` : la part gagnée en battant le score de l'aurificateur. */
export type Gains = { xp: number; gold: number; golden?: { gold: number; items: Quantities }; items: Quantities; reputation: Partial<Reputations>; standing?: ReputationGain[] };

/** Objets de quête que le joueur a fabriqués lui-même avec une bouteille : il les garde. */
export const HOMEMADE = ["QuestObj(geminishregular)", "QuestObj(milk)", "QuestObj(menthol)"];

/** Tire les gains d'une partie : des éléments débloqués pendant la partie, et les objets mis de côté, sauf ceux que la quête a pris. */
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
  // Une partie de coupe se joue toujours pour son école.
  return { xp, gold, items, reputation: playReputation(school, cup.counts ? school : findPlace(placeId).school, scoreFactor(state.score) * cup.bonus) };
}

export const knownRecipes = async (tx: Tx, userId: number) =>
  new Set((await tx.query<{ recipe: string }>("SELECT recipe FROM player_recipes WHERE user_id = $1 AND known", [userId])).rows.map((r) => r.recipe));

export async function drawUnknownRecipes(tx: Tx, player: Player, count: number, filter?: RecipeFilter) {
  const known = await knownRecipes(tx, player.user_id);
  return drawRecipes(count, (id) => known.has(id), filter);
}

/** Prépare le choix de recettes dès que l'expérience suffit pour passer au niveau suivant. */
export async function prepareGrade(tx: Tx, userId: number): Promise<void> {
  const { rows: [player] } = await tx.query<Player>("SELECT * FROM players WHERE user_id = $1", [userId]);
  const needed = xpNeeded(player.grade);
  if (needed === null || player.xp < needed || player.grade_choice) return;
  // Une recette par catégorie, comme sur la page d'origine.
  const options: string[] = [];
  for (const category of RECIPE_CATEGORIES) options.push(...(await drawUnknownRecipes(tx, player, 1, { category })).map((r) => r.id));
  await tx.query("UPDATE players SET grade_choice = $2 WHERE user_id = $1", [userId, options]);
}

/** Recette que l'école offre à ce niveau : la première que le joueur n'a pas. */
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

/** Dotation d'un nouveau joueur : de quoi réussir la première recette, que le gardien du donjon lui donnera. */
export async function welcome(tx: Tx, userId: number, dailyTokens: number): Promise<void> {
  await change(tx, userId, { "tokens": dailyTokens, "Elt(0)": 2, "Elt(1)": 2, "Elt(3)": 2 }, "welcome");
}
