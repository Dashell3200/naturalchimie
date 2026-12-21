import type { Tx } from "./db.ts";
import type { GameState } from "../engine/game.ts";
import { elements, itemInfo } from "./items.ts";
import { rewardFactors } from "./places.ts";
import { drawRecipes, pickIndex } from "./recipes.ts";
import { change, type Player, type Quantities } from "./wallet.ts";

// Valeurs de Data.hx dans l'archive.
const ELEMENTS_WON = [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18];
const XP_FOR_GRADE = [0, 80, 80, 160, 250, 320, 400, 520, 670, 760, 890, 1060, 1250];
const AVERAGE_XP = 4.2;
const AVERAGE_GOLD = 85;
const REFERENCE_SCORE = 40_000;
const MAX_FACTOR = 2.5;
const RANK_POINTS = [0, 8, 23, 63, 153, 299];
const RANK_UP_PERCENT = [100, 100, 100, 70, 70, 70, 45, 45, 45, 45, 0];

const GRADES = [
  "Profane", "Aspirant", "Brave aspirant", "Aspirant confirmé", "Petit apprenti", "Apprenti", "Grand apprenti", "Presqualchimiste",
  "Alchimiste certifié", "Alchimiste certifié 2e niveau", "Alchimiste certifié 3e niveau", "Alchimiste certifié 4e niveau", "Alchimiste certifié 5e niveau",
];
const RANKS = ["Complètement novice", "Pas très doué", "On se débrouille", "Plutôt fortiche", "Super balèze", "Les doigts dans le nez"];
const GRADE_CHOICES = 3;
/** Un esprit d'école donne un élément de plus par partie. */
export const SPIRIT_EFFECTS = ["apav", "gmav", "jzav", "skav"];

export const gradeName = (grade: number) => GRADES[grade];
/** Expérience à réunir pour passer au niveau suivant, ou null au dernier niveau. */
export const xpNeeded = (grade: number): number | null => XP_FOR_GRADE[grade + 1] ?? null;

export const rankOf = (points: number) => {
  const level = RANK_POINTS.findLastIndex((cap) => points >= cap);
  return { level, rank: RANKS[level], points, next: RANK_POINTS[level + 1] ?? null };
};
const CATEGORIES = { elem: "Élémentaire", morph: "Cosmétique", stupid: "Inutilité publique", cloth: "Vestimentaire", object: "Combat alchimique" };
export const categoryName = (id: string) => CATEGORIES[id as keyof typeof CATEGORIES];

export const rankList = (rows: { category: string; points: number }[]) =>
  Object.entries(CATEGORIES).map(([id, name]) => ({ id, category: name, ...rankOf(rows.find((r) => r.category === id)?.points ?? 0) }));

/** Chances, en pour cent, qu'une réussite de plus fasse progresser le rang. */
export const rankChance = (uses: number) => RANK_UP_PERCENT[Math.min(uses, RANK_UP_PERCENT.length - 1)];

/**
 * Le calcul d'origine était dans le code perdu du serveur. Celui-ci en garde les repères connus :
 * 4,2 points et 85 kubors pour 40 000 points, plus avec un meilleur score, avec un plafond à 2,5 fois.
 */
export function scoreGains(score: number): { xp: number; gold: number } {
  const factor = Math.min(MAX_FACTOR, Math.sqrt(score / REFERENCE_SCORE));
  return { xp: Math.max(1, Math.round(AVERAGE_XP * factor)), gold: Math.max(5, Math.round(AVERAGE_GOLD * factor)) };
}

export type Gains = { xp: number; gold: number; items: Quantities };

/** Tire les gains d'une partie : des éléments débloqués pendant la partie, et les objets mis de côté. */
export function drawGains(state: GameState, grade: number, placeId: string, bonusElements: number): Gains {
  const factors = rewardFactors(placeId);
  const unlocked = state.config.chain.slice(0, state.level);
  const weights = unlocked.map((id) => Math.round(elements[id].weight * (factors[`Elt(${id})`] ?? 1)));
  const items: Quantities = {};
  const add = (item: string, quantity: number) => (items[item] = (items[item] ?? 0) + quantity);
  for (let i = 0; i < ELEMENTS_WON[grade] + bonusElements; i++) add(`Elt(${unlocked[pickIndex(weights)]})`, 1);
  for (const [item, quantity] of Object.entries(state.rewards)) if (itemInfo(item)?.inventory) add(item, quantity);
  return { ...scoreGains(state.score), items };
}

const knownRecipes = async (tx: Tx, userId: number) =>
  new Set((await tx.query<{ recipe: string }>("SELECT recipe FROM player_recipes WHERE user_id = $1 AND known", [userId])).rows.map((r) => r.recipe));

export async function drawUnknownRecipes(tx: Tx, player: Player, count: number) {
  const known = await knownRecipes(tx, player.user_id);
  return drawRecipes(count, (id) => known.has(id), null);
}

/** Prépare le choix de recettes dès que l'expérience suffit pour passer au niveau suivant. */
export async function prepareGrade(tx: Tx, userId: number): Promise<void> {
  const { rows: [player] } = await tx.query<Player>("SELECT * FROM players WHERE user_id = $1", [userId]);
  const needed = xpNeeded(player.grade);
  if (needed === null || player.xp < needed || player.grade_choice) return;
  const options = await drawUnknownRecipes(tx, player, GRADE_CHOICES);
  await tx.query("UPDATE players SET grade_choice = $2 WHERE user_id = $1", [userId, options.map((r) => r.id)]);
}

export const learnRecipe = (tx: Tx, userId: number, recipe: string) =>
  tx.query(
    `INSERT INTO player_recipes (user_id, recipe, known) VALUES ($1, $2, true)
     ON CONFLICT (user_id, recipe) DO UPDATE SET known = true`,
    [userId, recipe],
  );

/** Dotation d'un nouveau joueur : de quoi réussir sa première recette. */
export async function welcome(tx: Tx, userId: number, dailyTokens: number): Promise<void> {
  await change(tx, userId, { "tokens": dailyTokens, "Elt(0)": 2, "Elt(1)": 2, "Elt(3)": 2 }, "welcome");
  await learnRecipe(tx, userId, "feuila");
}
