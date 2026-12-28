import { categoryName } from "@naturalchimie/common/names.ts";
import { say } from "@naturalchimie/common/text.ts";
import type { Bag, CauldronOutcome, Grimoire } from "@naturalchimie/common/contract.ts";
import type { Tx } from "../core/db.ts";
import { talkAfterRecipe } from "../models/quests/dialogs.ts";
import { HttpError } from "../core/errors.ts";
import { isQuestObject, itemInfo } from "../models/world/items.ts";
import { keeperFace, keeperOnDuty, remarkOn } from "../models/world/keeper.ts";
import { findPlace } from "../models/world/places.ts";
import { learnRecipe, prepareGrade, schoolGift, xpNeeded } from "../models/player/progress.ts";
import type { AsPlayer } from "./asPlayer.ts";
import type { Player } from "../models/player/player.ts";
import { currentQuest, lentRecipes } from "../models/quests/quests.ts";
import { amounts, integer, ITEM, object, orNull, type App } from "../core/routes.ts";
import { change, readBelt, readInventory } from "../models/player/wallet.ts";
import { rankList, readRanks } from "../models/player/ranks.ts";
import { isForbidden, recipeById, recipes } from "../models/world/recipes.ts";
import { beltLimit, brew } from "../models/world/alchemy.ts";

export function registerAlchemy(app: App, asPlayer: AsPlayer) {
  const bag = async (tx: Tx, player: Player): Promise<Bag> => {
    const active = await currentQuest(tx, player.user_id);
    const brewing = lentRecipes(active).length > 0;
    return {
      items: await readInventory(tx, player.user_id),
      belt: await readBelt(tx, player),
      quest: active?.progress.bag ?? {},
      // Only a recipe asked for by the quest can consume its items.
      questIngredients: brewing ? Object.fromEntries(Object.entries(active!.progress.bag).filter(([item]) => isQuestObject(item))) : {},
    };
  };

  app.get("/api/inventory", (request) => asPlayer(request, bag));

  app.post(
    "/api/belt",
    { schema: { body: object({ position: integer(0, 3), item: orNull(ITEM) }) } },
    (request) =>
      asPlayer(request, async (tx, player) => {
        const { position, item } = request.body;
        if (position >= player.belt_size) throw new HttpError(409, say("errors.pocketLocked"));
        await tx.query("DELETE FROM belt_slots WHERE user_id = $1 AND position = $2", [player.user_id, position]);
        if (item) {
          const { items, belt } = await bag(tx, player);
          const worn = belt.filter((b) => b === item).length;
          if (!itemInfo(item)?.playable) throw new HttpError(422, say("errors.notPlayable"));
          if ((items[item] ?? 0) <= worn) throw new HttpError(409, say("errors.notEnough"));
          if (worn >= beltLimit(item)) throw new HttpError(409, say("errors.tooManyCarried"));
          await tx.query("INSERT INTO belt_slots (user_id, position, item) VALUES ($1, $2, $3)", [player.user_id, position, item]);
        }
        return bag(tx, player);
      }),
  );

  app.get("/api/grimoire", (request) =>
    asPlayer<Grimoire>(request, async (tx, player) => {
      const mine = await tx.query<{ recipe: string; uses: number }>("SELECT recipe, uses FROM player_recipes WHERE user_id = $1 AND known", [player.user_id]);
      const active = await currentQuest(tx, player.user_id);
      const lent = lentRecipes(active).map((recipe) => ({ recipe, uses: 0 }));
      return {
        total: recipes.length,
        keeper: keeperFace(keeperOnDuty(player, active?.quest.id ?? null)),
        ranks: rankList(await readRanks(tx, player.user_id)),
        recipes: [...lent, ...mine.rows.filter((r) => !lent.some((l) => l.recipe === r.recipe))]
          .map(({ recipe: id, uses }, i) => {
            const recipe = recipeById.get(id)!;
            const { name, school, category, description, flavor, needs, result } = recipe;
            return { id, name, school, category: categoryName(category), description, flavor, needs, result: result.type === "add" ? { item: result.item, quantity: result.quantity } : null, uses, lent: i < lent.length, forbidden: i >= lent.length && isForbidden(recipe, player.school) };
          }),
      };
    }),
  );

  app.post(
    "/api/cauldron",
    { schema: { body: object({ ingredients: amounts(999, { minProperties: 1, maxProperties: 100 }) }) } },
    (request) =>
      asPlayer<CauldronOutcome>(request, async (tx, player) => {
        const { ingredients } = request.body;
        for (const item of Object.keys(ingredients)) {
          const info = itemInfo(item);
          if (!info?.cauldron || !info.inventory) throw new HttpError(422, say("errors.notIngredient"));
        }
        if (!findPlace(player.place_id).cauldron) throw new HttpError(409, say("errors.noCauldron"));
        const keeper = keeperOnDuty(player, (await currentQuest(tx, player.user_id))?.quest.id ?? null);
        const outcome = await brew(tx, player, ingredients);
        return { ...outcome, remark: remarkOn(keeper, outcome), ...(outcome.success && outcome.forQuest && (await talkAfterRecipe(tx, player, outcome.recipeId))) };
      }),
  );

  /** Validates the move to the next level, with a recipe as a reward. */
  app.post(
    "/api/grade",
    { schema: { body: object({ recipe: orNull(ITEM) }) } },
    (request) =>
      asPlayer(request, async (tx, player) => {
        const { recipe } = request.body;
        const options = player.grade_choice;
        if (!options) throw new HttpError(409, say("errors.needsXp"));
        if (options.length ? !recipe || !options.includes(recipe) : recipe) throw new HttpError(422, say("errors.chooseRecipe"));
        await tx.query("UPDATE players SET grade = grade + 1, grade_choice = NULL WHERE user_id = $1", [player.user_id]);
        await change(tx, player.user_id, { xp: -xpNeeded(player.grade)! }, `grade:${player.grade + 1}`);
        // Before the chosen recipe, so as to offer the one the page announced.
        const gift = await schoolGift(tx, player, player.grade + 1);
        for (const id of new Set([gift?.id, recipe])) if (id) await learnRecipe(tx, player.user_id, id);
        await prepareGrade(tx, player.user_id);
        return { grade: player.grade + 1 };
      }),
  );
}
