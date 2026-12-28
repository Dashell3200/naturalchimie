import { amountOf, itemName } from "@naturalchimie/common/names.ts";
import { say, type Text } from "@naturalchimie/common/text.ts";
import { acquire, lose } from "../player/belongings.ts";
import { CTHULHU } from "./facts.ts";
import { randomInt } from "node:crypto";
import type { Brew } from "@naturalchimie/common/contract.ts";
import { HOUR_MS } from "../../core/calendar.ts";
import { savedElement } from "../classes/classRace.ts";
import type { Tx } from "../../core/db.ts";
import { HttpError } from "../../core/errors.ts";
import { changeFace } from "../player/face.ts";
import { giveSmileys, giveColor } from "../community/forumPerks.ts";
import { elements, isQuestObject, itemInfo, elementOf } from "./items.ts";
import { nextShift } from "./keeper.ts";
import { count } from "../player/counters.ts";
import { isKeeperAway, type Player } from "../player/player.ts";
import type { Quantities } from "@naturalchimie/common/quantities.ts";
import { brewingGoal, currentQuest, lentRecipes, recordBrew, takeFromBag, type ActiveQuest } from "../quests/quests.ts";
import { change, readInventory } from "../player/wallet.ts";
import { rankChance, rankList, rankOf } from "../player/ranks.ts";
import { findRecipe, isForbidden, recipes, type FaceChange, type Recipe, type Result } from "./recipes.ts";

/** Title counter of each recipe category. */
const CATEGORY_COUNTERS: Record<string, string> = { elem: "relem", morph: "rcos", cloth: "rvest", object: "rcomb", stupid: "rstup" };
const SPIRIT_HOURS: Record<string, number> = { pkav: 120, apav: 720, gmav: 720, jzav: 720, skav: 720 };
/** Number of copies of the same item in the belt. */
export const beltLimit = (item: string) => ({ Empty: 4, PolarBomb: 2 })[item] ?? 1;

for (const { result } of recipes) {
  // An error in the data must stop the server at startup, not a recipe in progress.
  if (result.type === "add") {
    if (!itemInfo(result.item)?.inventory) throw new Error(`result outside the inventory: ${result.item}`);
    const element = elementOf(result.item);
    if (element !== null && !elements[element]) throw new Error(`unknown element: ${result.item}`);
  }
  if (result.type === "spirit" && !SPIRIT_HOURS[result.effect]) throw new Error(`unknown effect: ${result.effect}`);
}

/** Items produced by a recipe, known in advance. */
const productsOf = ({ result }: Recipe): Quantities => (result.type === "add" && itemInfo(result.item) ? { [result.item]: result.quantity } : {});

/** Quest items are only used by the recipe it asks for: a mixing mistake must not block it. */
async function takeIngredients(tx: Tx, userId: number, ingredients: Quantities, active: ActiveQuest | null, forQuest: boolean) {
  const bag = active?.progress.bag ?? {};
  const fromBag = Object.fromEntries(Object.entries(ingredients).flatMap(([item, n]) => (isQuestObject(item) && bag[item] ? [[item, Math.min(n, bag[item])]] : [])));
  if (forQuest) takeFromBag(active!.progress, fromBag);
  else {
    const stock = await readInventory(tx, userId);
    const reserved = Object.keys(fromBag).find((item) => (stock[item] ?? 0) < ingredients[item]);
    if (reserved) throw new HttpError(409, say("errors.keepForQuest", { item: itemName(reserved) }));
  }
  const paid = Object.entries(ingredients).map(([item, n]) => [item, (forQuest ? fromBag[item] ?? 0 : 0) - n]);
  await change(tx, userId, Object.fromEntries(paid), "cauldron");
}

/** Throws the ingredients into the cauldron. They are lost in every case. */
export async function brew(tx: Tx, player: Player, ingredients: Quantities, random: (n: number) => number = randomInt): Promise<Brew> {
  const userId = player.user_id;
  const active = await currentQuest(tx, player.user_id);
  const lent = lentRecipes(active);
  const { rows } = await tx.query<{ recipe: string; known: boolean; uses: number }>("SELECT * FROM player_recipes WHERE user_id = $1", [userId]);
  const mine = new Map(rows.map((r) => [r.recipe, r]));
  const found = findRecipe(ingredients, (id) => lent.includes(id) || (mine.get(id)?.known ?? false), random);
  const products = found ? productsOf(found.recipe) : {};
  const step = found && brewingGoal(active, found.recipe.id, products);
  await takeIngredients(tx, userId, ingredients, active, step?.goal.type === "cauldron");
  if (!found) {
    await count(tx, userId, { rfail: 1 });
    return { success: false };
  }

  const { recipe, joker } = found;
  const confiscated = !isKeeperAway(player) && !step && isForbidden(recipe, player.school);
  const kept = step ? await recordBrew(tx, userId, active!, step.index, products) : {};
  const result = await applyResult(tx, player, recipe, joker, confiscated, kept);
  // Only elements and combat items can be doubled by the class.
  const [made] = Object.entries(products).map(([item, n]) => ({ item, quantity: n - (kept[item] ?? 0) }));
  const doubles = !confiscated && made?.quantity > 0 && (recipe.category === "elem" || recipe.category === "object");
  await tx.query("UPDATE players SET last_brew = $2 WHERE user_id = $1", [userId, doubles ? made : null]);
  const saved = await savedElement(tx, player, ingredients);
  await tx.query(
    `INSERT INTO player_recipes (user_id, recipe, uses) VALUES ($1, $2, 1)
     ON CONFLICT (user_id, recipe) DO UPDATE SET uses = player_recipes.uses + 1, known = player_recipes.known AND NOT $3`,
    [userId, recipe.id, recipe.flash],
  );

  await count(tx, userId, confiscated ? { rconf: 1 } : { rdone: 1, [CATEGORY_COUNTERS[recipe.category]]: 1, ...(!step && isForbidden(recipe, player.school) && { rforb: 1 }) });

  let rankUp = null;
  const rankPoint = random(100) < rankChance(mine.get(recipe.id)?.uses ?? 0) ? recipe.category : null;
  if (rankPoint) {
    const { rows: [{ points }] } = await tx.query<{ points: number }>(
      `INSERT INTO recipe_ranks (user_id, category, points) VALUES ($1, $2, 1)
       ON CONFLICT (user_id, category) DO UPDATE SET points = recipe_ranks.points + 1 RETURNING points`,
      [userId, recipe.category],
    );
    if (rankOf(points).level > rankOf(points - 1).level) {
      const { category, rank } = rankList([{ category: recipe.category, points }]).find((r) => r.id === recipe.category)!;
      rankUp = { category, rank };
      // Chouettex will come to announce it on behalf of the Guild.
      await acquire(tx, userId, "nrank");
    }
  }
  return { success: true, recipe: recipe.name, recipeId: recipe.id, category: recipe.category, wasKnown: lent.includes(recipe.id) || (mine.get(recipe.id)?.known ?? false), confiscated, result: { type: recipe.result.type, ...result, detail: detailOf(recipe.result) }, rankPoint, rankUp, forQuest: step !== null, saved };
}

function detailOf(result: Result): string | null {
  switch (result.type) {
    case "smiley":
    case "color": return result.name;
    case "keeper":
    case "kaboom": return result.effect;
    default: return null;
  }
}

async function applyResult(tx: Tx, player: Player, recipe: Recipe, joker: string | null, confiscated: boolean, kept: Quantities): Promise<{ text: Text; items: Quantities }> {
  const userId = player.user_id;
  const { result } = recipe;
  const cause = `recipe:${recipe.id}`;
  // A free ingredient that is not an element gives a random result.
  const jokerId = joker === null ? 0 : elementOf(joker) ?? randomInt(27);
  const onlyText = (text: Text) => ({ text, items: {} });
  const newFace = (changes: FaceChange[]) =>
    // The floating pyram keeps its shape: only its color follows the free ingredient.
    changeFace(player.face, changes, (part) => (recipe.id === "scthat" && part !== 25 ? 0 : jokerId));

  switch (result.type) {
    case "add": {
      const item = result.item === "Destroyer(null)" ? `Destroyer(${jokerId})` : result.item;
      const items = { [item]: result.quantity };
      if (!confiscated) await change(tx, userId, { [item]: result.quantity - (kept[item] ?? 0) }, cause);
      return { text: amountOf(result.quantity, item), items };
    }
    case "win": {
      const items = Object.fromEntries(Object.entries({ tokens: result.tokens, gold: result.gold }).filter(([, n]) => n > 0));
      if (!confiscated) await change(tx, userId, items, cause);
      return { text: result.gold ? say("events.kubors", { n: result.gold }) : say("events.pyrams", { n: result.tokens }), items };
    }
    case "face":
      if (!confiscated) await tx.query("UPDATE players SET face = $2 WHERE user_id = $1", [userId, newFace(result.changes)]);
      return onlyText(say("events.faceChanged"));
    case "spirit":
      if (!confiscated) {
        await tx.query("DELETE FROM player_effects WHERE user_id = $1 AND effect = ANY($2)", [userId, Object.keys(SPIRIT_HOURS)]);
        await tx.query("INSERT INTO player_effects (user_id, effect, expires_at, face) VALUES ($1, $2, $3, $4)", [
          userId, result.effect, new Date(Date.now() + SPIRIT_HOURS[result.effect] * HOUR_MS), newFace(result.changes),
        ]);
      }
      return onlyText(say("events.transformed", { days: SPIRIT_HOURS[result.effect] / 24 }));
    case "smiley":
      if (!confiscated) {
        await giveSmileys(tx, userId, result.name, result.quantity);
      }
      return onlyText(say("events.smileys", { n: result.quantity }));
    case "color":
      if (!confiscated) {
        await giveColor(tx, userId, result.name, result.days);
      }
      return onlyText(say("events.newInk"));
    case "keeper":
      // The keeper returns at the next changing of the guard.
      await tx.query("UPDATE players SET keeper_away_until = $2 WHERE user_id = $1", [userId, nextShift()]);
      return onlyText(say("events.keeperLeft"));
    case "kaboom":
      await lose(tx, userId, CTHULHU);
      return onlyText(say("events.banished"));
  }
}
