/** The names of the game's things, by their ids. */
import type { School } from "./schools.ts";
import { say, type Text } from "./text.ts";

const named = (kind: string) => (id: string | number): Text => say(`names.${kind}.${id}`);
export const itemName = named("item");
export const placeName = named("place");
export const regionName = named("region");
export const recipeName = named("recipe");
export const categoryName = named("category");
/** How good a player is at a category of recipes, from 0 to 5. */
export const rankName = named("rank");
export const gradeName = named("grade");
export const questName = named("quest");
export const dialogName = named("dialog");
export const personName = named("person");
export const belongingName = named("belonging");
export const shopName = named("shop");
export const counterName = named("counter");
/** `id` is of the form « quest:15 ». */
export const titleName = named("title");
export const knowledgeName = named("knowledge");
export const rewardName = named("wheel");
export const rubricName = named("rubric");
export const refusalName = named("refusal");
export const reputationName = named("reputation");
export const schoolName: (id: School) => Text = named("school");
/** « de la Guilde », « d'Audepint »… */
export const ofSchool: (id: School) => Text = named("ofSchool");

export const amountOf = (n: number, item: string) => say("events.amount", { n, item: itemName(item) });
export const recipeWon = (id: string) => say("events.recipeNamed", { recipe: recipeName(id) });

/** In a class's chest, recipes wait in the form « Recipe(id) ». */
export const recipeInChest = (item: string) => /^Recipe\((\w+)\)$/.exec(item)?.[1];
export const chestItemName = (item: string) => {
  const recipe = recipeInChest(item);
  return recipe ? recipeWon(recipe) : itemName(item);
};
