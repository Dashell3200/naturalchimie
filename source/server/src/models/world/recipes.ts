import { recipeName } from "@naturalchimie/common/names.ts";
import { say, type Text } from "@naturalchimie/common/text.ts";
import { randomInt } from "node:crypto";
import type { School } from "@naturalchimie/common/schools.ts";
import { readData } from "./items.ts";
import type { Quantities } from "@naturalchimie/common/quantities.ts";

type Way = "random" | "school" | "black" | "quest" | "race" | "secretrace";
export type Recipe = {
  id: string;
  name: Text;
  school: string;
  category: string;
  description: Text;
  /** A longer story, when the original game tells one. */
  flavor: Text | null;
  forbidden: boolean;
  questOnly: boolean;
  flash: boolean;
  needs: { item: string; quantity: number }[];
  sources: { way: Way; weight: number }[];
  result: Result;
};

export type FaceChange =
  | { type: "set"; part: number; value: number }
  | { type: "random"; part: number; count: number; from: number }
  | { type: "step"; part: number; by: 1 | -1 };
export type Result =
  | { type: "add"; item: string; quantity: number }
  | { type: "win"; tokens: number; gold: number }
  | { type: "face"; changes: FaceChange[] }
  | { type: "spirit"; effect: string; changes: FaceChange[] }
  | { type: "smiley"; name: string; quantity: number }
  | { type: "color"; name: string; days: number }
  | { type: "keeper"; effect: string }
  | { type: "kaboom"; effect: string };

/** Translates the result noted in the archive, for example « add(Dynamit(1):2) ». */
function parseResult(source: string): Result {
  const [, name, args] = /^(\w+)\((.*)\)$/.exec(source) ?? [];
  const numbers = (count: number) => {
    const values = args.split(",").map(Number);
    if (values.length !== count || !values.every(Number.isInteger)) throw new Error(`invalid result: ${source}`);
    return values;
  };
  const faces = (parts: string[]) =>
    parts.flatMap((part) => {
      const result = parseResult(part);
      if (result.type !== "face") throw new Error(`invalid result: ${source}`);
      return result.changes;
    });

  switch (name) {
    case "add": {
      const [, item, quantity = "1"] = /^(\w+(?:\(\w+\))?)(?::(\d+))?$/.exec(args) ?? [];
      if (item) return { type: "add", item, quantity: Number(quantity) };
      break;
    }
    case "win": {
      const [tokens, gold] = numbers(2);
      return { type: "win", tokens, gold };
    }
    case "avatar": {
      const [part, value] = numbers(2);
      return { type: "face", changes: [{ type: "set", part, value }] };
    }
    case "avatarrand": {
      const [part, count, from] = numbers(3);
      return { type: "face", changes: [{ type: "random", part, count, from }] };
    }
    case "avatarinc": {
      const [part, up] = numbers(2);
      return { type: "face", changes: [{ type: "step", part, by: up > 0 ? 1 : -1 }] };
    }
    case "avatarlist": return { type: "face", changes: faces(args.split(":")) };
    case "avatartemp": {
      const [effect, ...parts] = args.split(":");
      return { type: "spirit", effect, changes: faces(parts) };
    }
    case "smiley": {
      const [smiley, quantity] = args.split(",");
      return { type: "smiley", name: smiley, quantity: Number(quantity) };
    }
    case "color": {
      const [color, days] = numbers(2);
      return { type: "color", name: String(color), days };
    }
    case "keepergoout": return { type: "keeper", effect: args };
    case "kaboom": return { type: "kaboom", effect: args };
  }
  throw new Error(`unknown result: ${source}`);
}

export const recipes: Recipe[] = readData<(Omit<Recipe, "name" | "description" | "flavor" | "result"> & { flavor?: true; result: string })[]>("recipes").map((r) => ({
  ...r,
  name: recipeName(r.id),
  description: say(`recipes.${r.id}.description`),
  flavor: r.flavor ? say(`recipes.${r.id}.flavor`) : null,
  result: parseResult(r.result),
}));
export const recipeById = new Map(recipes.map((r) => [r.id, r]));

/** Compares the ingredients to the needs, to the exact unit. `joker` is the free ingredient of some recipes. */
export function matchRecipe(recipe: Recipe, ingredients: Quantities): { joker: string | null } | null {
  const left = { ...ingredients };
  let hasJoker = false;
  for (const { item, quantity } of recipe.needs) {
    if (item === "Joker") {
      hasJoker = true;
      continue;
    }
    left[item] = (left[item] ?? 0) - quantity;
    if (left[item] < 0) return null;
  }
  const extra = Object.entries(left).filter(([, quantity]) => quantity > 0);
  if (!hasJoker) return extra.length ? null : { joker: null };
  return extra.length === 1 && extra[0][1] === 1 ? { joker: extra[0][0] } : null;
}

/** One chance in how many to succeed at a recipe absent from the grimoire. Zero: never. */
function luckOdds(recipe: Recipe): number {
  if (recipe.flash || recipe.questOnly || recipe.id === "beta") return 0;
  if (recipe.forbidden) return 2000;
  return recipe.sources.every((s) => s.way === "random") ? 2 : 5;
}

/** Finds the recipe made, or null if the cauldron explodes. */
export function findRecipe(ingredients: Quantities, isKnown: (id: string) => boolean, random: (n: number) => number = randomInt) {
  const matches = recipes.flatMap((recipe) => {
    const match = matchRecipe(recipe, ingredients);
    return match ? [{ recipe, ...match }] : [];
  });
  const known = matches.find((m) => isKnown(m.recipe.id));
  if (known) return known;
  const candidate = matches.find((m) => luckOdds(m.recipe) > 0);
  return candidate && random(luckOdds(candidate.recipe)) === 0 ? candidate : null;
}

/** Forbidden to the player: by the Guild, or because it belongs to another school. */
export const isForbidden = (recipe: Recipe, school: School) =>
  recipe.forbidden || (recipe.school !== "gu" && recipe.school !== school);

export type RecipeFilter = { category?: string; minWeight?: number; maxWeight?: number };

/**
 * Draws randomly distributed recipes, without duplicates, among those the player does not have.
 * Like Recipe.getRandomRecipe, the draw can give a forbidden recipe.
 */
export function drawRecipes(count: number, isKnown: (id: string) => boolean, filter: RecipeFilter = {}): Recipe[] {
  const { category, minWeight = 1, maxWeight = Infinity } = filter;
  const pool = recipes.flatMap((recipe) => {
    const weight = recipe.sources.find((s) => s.way === "random")?.weight ?? 0;
    return weight >= minWeight && weight <= maxWeight && !isKnown(recipe.id) && (!category || recipe.category === category) ? [{ recipe, weight }] : [];
  });
  const drawn: Recipe[] = [];
  while (drawn.length < count && pool.length) {
    const i = pickIndex(pool.map((p) => p.weight));
    drawn.push(pool.splice(i, 1)[0].recipe);
  }
  return drawn;
}

/** Server-side weighted draw, unpredictable for the player. */
export function pickIndex(weights: number[]): number {
  let n = randomInt(weights.reduce((sum, w) => sum + w, 0));
  return weights.findIndex((w) => (n -= w) < 0);
}
