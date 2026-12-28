import type { Rank } from "@naturalchimie/common/contract.ts";
import type { Db, Tx } from "./db.ts";

// Transmutation ranks, one per recipe category. Values from Data.hx and texts.xml in the archive.
const RANK_POINTS = [0, 8, 23, 63, 153, 299];
const RANK_UP_PERCENT = [100, 100, 100, 70, 70, 70, 45, 45, 45, 45, 0];
const RANKS = ["Complètement novice", "Pas très doué", "On se débrouille", "Plutôt fortiche", "Super balèze", "Les doigts dans le nez"];

export const rankOf = (points: number) => {
  const level = RANK_POINTS.findLastIndex((cap) => points >= cap);
  return { level, rank: RANKS[level], points, next: RANK_POINTS[level + 1] ?? null };
};

const CATEGORIES = { elem: "Élémentaire", morph: "Cosmétique", stupid: "Inutilité publique", cloth: "Vestimentaire", object: "Combat alchimique" };
export const RECIPE_CATEGORIES = Object.keys(CATEGORIES);
export const categoryName = (id: string) => CATEGORIES[id as keyof typeof CATEGORIES];

type RankPoints = { category: string; points: number };
export const readRanks = async (db: Db | Tx, userId: number) => (await db.query<RankPoints>("SELECT category, points FROM recipe_ranks WHERE user_id = $1", [userId])).rows;

export const rankList = (rows: RankPoints[]): Rank[] =>
  Object.entries(CATEGORIES).map(([id, name]) => ({ id, category: name, ...rankOf(rows.find((r) => r.category === id)?.points ?? 0) }));

/** Chances, in percent, that one more success makes the rank progress. */
export const rankChance = (uses: number) => RANK_UP_PERCENT[Math.min(uses, RANK_UP_PERCENT.length - 1)];