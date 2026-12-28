// Rangs de transmutation, un par catégorie de recettes. Valeurs de Data.hx et texts.xml dans l'archive.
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

export const rankList = (rows: { category: string; points: number }[]): Rank[] =>
  Object.entries(CATEGORIES).map(([id, name]) => ({ id, category: name, ...rankOf(rows.find((r) => r.category === id)?.points ?? 0) }));

/** Chances, en pour cent, qu'une réussite de plus fasse progresser le rang. */
export const rankChance = (uses: number) => RANK_UP_PERCENT[Math.min(uses, RANK_UP_PERCENT.length - 1)];import type { Rank } from "../contract.ts";

