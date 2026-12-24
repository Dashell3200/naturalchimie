import { CTHULHU } from "./facts.ts";
import { randomInt } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { savedElement } from "./classRace.ts";
import type { Tx } from "./db.ts";
import { talkAfterRecipe } from "./dialogs.ts";
import { HttpError } from "./errors.ts";
import { changeFace } from "./face.ts";
import { elements, isQuestObject, itemInfo, itemName } from "./items.ts";
import { keeperFace, keeperOnDuty, remarkOn } from "./keeper.ts";
import { findPlace } from "./places.ts";
import { learnRecipe, prepareGrade, schoolGift, xpNeeded } from "./progress.ts";
import { brewingGoal, currentQuest, lentRecipes, recordBrew, takeFromBag, type ActiveQuest } from "./quests.ts";
import { categoryName, rankChance, rankList, rankOf } from "./ranks.ts";
import { findRecipe, isForbidden, recipeById, recipes, type FaceChange, type Recipe, type Result } from "./recipes.ts";
import { count } from "./titles.ts";
import { change, isKeeperAway, readBelt, readInventory, type AsPlayer, type Player, type Quantities } from "./wallet.ts";

/** Compteur de titres de chaque catégorie de recettes. */
const CATEGORY_COUNTERS: Record<string, string> = { elem: "relem", morph: "rcos", cloth: "rvest", object: "rcomb", stupid: "rstup" };
const HOUR_MS = 3_600_000;
const SPIRIT_HOURS: Record<string, number> = { pkav: 120, apav: 720, gmav: 720, jzav: 720, skav: 720 };
/** Nombre d'exemplaires d'un même objet dans la ceinture. */
const beltLimit = (item: string) => ({ Empty: 4, PolarBomb: 2 })[item] ?? 1;

for (const { result } of recipes) {
  // Une erreur dans les données doit arrêter le serveur au démarrage, pas une recette en cours.
  const element = result.type === "add" && /^Elt\((\d+)\)$/.exec(result.item);
  if (result.type === "add" && !itemInfo(result.item)?.inventory) throw new Error(`résultat hors inventaire : ${result.item}`);
  if (element && !elements[Number(element[1])]) throw new Error(`élément inconnu : ${result.item}`);
  if (result.type === "spirit" && !SPIRIT_HOURS[result.effect]) throw new Error(`effet inconnu : ${result.effect}`);
}

export type CauldronOutcome =
  | { success: false }
  | {
      success: true;
      recipe: string;
      recipeId: string;
      category: string;
      /** Vrai si le joueur connaissait déjà la recette. */
      wasKnown: boolean;
      /** Vrai si le gardien a confisqué le résultat d'une recette interdite. */
      confiscated: boolean;
      /** `detail` nomme le smiley, la couleur ou l'effet produit. */
      result: { type: Result["type"]; text: string; items: Quantities; detail: string | null };
      /** Catégorie qui vient de gagner un point de rang. */
      rankPoint: string | null;
      rankUp: { category: string; rank: string } | null;
      /** Vrai si la quête suivie demandait cette transmutation. */
      forQuest: boolean;
      /** Élément rendu par un savoir de la classe. */
      saved: string | null;
    };

/** Objets produits par une recette, connus d'avance. */
const productsOf = ({ result }: Recipe): Quantities => (result.type === "add" && itemInfo(result.item) ? { [result.item]: result.quantity } : {});

/** Les objets de la quête ne servent qu'à la recette qu'elle demande : une erreur de mélange ne doit pas la bloquer. */
async function takeIngredients(tx: Tx, userId: number, ingredients: Quantities, active: ActiveQuest | null, forQuest: boolean) {
  const bag = active?.progress.bag ?? {};
  const fromBag = Object.fromEntries(Object.entries(ingredients).flatMap(([item, n]) => (isQuestObject(item) && bag[item] ? [[item, Math.min(n, bag[item])]] : [])));
  if (forQuest) takeFromBag(active!.progress, fromBag);
  else {
    const stock = await readInventory(tx, userId);
    const reserved = Object.keys(fromBag).find((item) => (stock[item] ?? 0) < ingredients[item]);
    if (reserved) throw new HttpError(409, `Gardez cet objet pour la recette de votre quête : ${itemName(reserved)}.`);
  }
  const paid = Object.entries(ingredients).map(([item, n]) => [item, (forQuest ? fromBag[item] ?? 0 : 0) - n]);
  await change(tx, userId, Object.fromEntries(paid), "cauldron");
}

/** Jette les ingrédients dans le chaudron. Ils sont perdus dans tous les cas. */
export async function brew(tx: Tx, player: Player, ingredients: Quantities, random: (n: number) => number = randomInt): Promise<CauldronOutcome> {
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
  // Seuls les éléments et les objets de combat peuvent être doublés par la classe.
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
      // Chouettex viendra l'annoncer au nom de la Guilde.
      await tx.query("INSERT INTO belongings (user_id, item) VALUES ($1, 'nrank') ON CONFLICT DO NOTHING", [userId]);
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

async function applyResult(tx: Tx, player: Player, recipe: Recipe, joker: string | null, confiscated: boolean, kept: Quantities): Promise<{ text: string; items: Quantities }> {
  const userId = player.user_id;
  const { result } = recipe;
  const cause = `recipe:${recipe.id}`;
  // Un ingrédient libre qui n'est pas un élément donne un résultat au hasard.
  const jokerId = joker === null ? 0 : Number(/^Elt\((\d+)\)$/.exec(joker)?.[1] ?? randomInt(27));
  const onlyText = (text: string) => ({ text, items: {} });
  const newFace = (changes: FaceChange[]) =>
    // Le pyram flottant garde sa forme : seule sa couleur suit l'ingrédient libre.
    changeFace(player.face, changes, (part) => (recipe.id === "scthat" && part !== 25 ? 0 : jokerId));

  switch (result.type) {
    case "add": {
      const item = result.item === "Destroyer(null)" ? `Destroyer(${jokerId})` : result.item;
      const items = { [item]: result.quantity };
      if (!confiscated) await change(tx, userId, { [item]: result.quantity - (kept[item] ?? 0) }, cause);
      return { text: `${result.quantity} × ${itemName(item)}`, items };
    }
    case "win": {
      const items = Object.fromEntries(Object.entries({ tokens: result.tokens, gold: result.gold }).filter(([, n]) => n > 0));
      if (!confiscated) await change(tx, userId, items, cause);
      return { text: result.gold ? `${result.gold} kubors` : `${result.tokens} pyram${result.tokens > 1 ? "s" : ""}`, items };
    }
    case "face":
      if (!confiscated) await tx.query("UPDATE players SET face = $2 WHERE user_id = $1", [userId, newFace(result.changes)]);
      return onlyText("Votre apparence a changé.");
    case "spirit":
      if (!confiscated) {
        await tx.query("DELETE FROM player_effects WHERE user_id = $1 AND effect = ANY($2)", [userId, Object.keys(SPIRIT_HOURS)]);
        await tx.query("INSERT INTO player_effects (user_id, effect, expires_at, face) VALUES ($1, $2, $3, $4)", [
          userId, result.effect, new Date(Date.now() + SPIRIT_HOURS[result.effect] * HOUR_MS), newFace(result.changes),
        ]);
      }
      return onlyText(`Vous êtes transformé pour ${SPIRIT_HOURS[result.effect] / 24} jours.`);
    case "smiley":
      if (!confiscated) {
        await tx.query(
          `INSERT INTO forum_perks (user_id, kind, name, quantity) VALUES ($1, 'smiley', $2, $3)
           ON CONFLICT (user_id, kind, name) DO UPDATE SET quantity = forum_perks.quantity + excluded.quantity`,
          [userId, result.name, result.quantity],
        );
      }
      return onlyText(`${result.quantity} smileys pour le forum.`);
    case "color":
      if (!confiscated) {
        await tx.query(
          `INSERT INTO forum_perks (user_id, kind, name, expires_at) VALUES ($1, 'color', $2, now() + make_interval(days => $3))
           ON CONFLICT (user_id, kind, name) DO UPDATE SET expires_at = excluded.expires_at`,
          [userId, result.name, result.days],
        );
      }
      return onlyText("Une nouvelle couleur d'écriture pour le forum.");
    case "keeper":
      // Le gardien revient à la relève suivante : 5 h, 11 h, 17 h ou 23 h, heure de Paris.
      await tx.query(
        `UPDATE players SET keeper_away_until = (
           SELECT min(t) FROM generate_series(paris::date + interval '5 hours', paris::date + interval '29 hours', '6 hours') AS t WHERE t > paris
         ) AT TIME ZONE 'Europe/Paris'
         FROM (SELECT now() AT TIME ZONE 'Europe/Paris' AS paris) AS clock WHERE user_id = $1`,
        [userId],
      );
      return onlyText("Le gardien des chaudrons s'est absenté. Personne ne surveille vos recettes.");
    case "kaboom":
      await tx.query("DELETE FROM belongings WHERE user_id = $1 AND item = $2", [userId, CTHULHU]);
      return onlyText("L'entité démoniaque est bannie.");
  }
}

export function registerAlchemy(app: FastifyInstance, asPlayer: AsPlayer) {
  const itemSchema = { type: "string", maxLength: 40 };

  const bag = async (tx: Tx, player: Player) => {
    const active = await currentQuest(tx, player.user_id);
    const brewing = lentRecipes(active).length > 0;
    return {
      items: await readInventory(tx, player.user_id),
      belt: await readBelt(tx, player),
      quest: active?.progress.bag ?? {},
      // Seule une recette demandée par la quête peut consommer ses objets.
      questIngredients: brewing ? Object.fromEntries(Object.entries(active!.progress.bag).filter(([item]) => isQuestObject(item))) : {},
    };
  };

  app.get("/api/inventory", (request) => asPlayer(request, bag));

  app.post<{ Body: { position: number; item: string | null } }>(
    "/api/belt",
    {
      schema: {
        body: {
          type: "object",
          required: ["position", "item"],
          additionalProperties: false,
          properties: { position: { type: "integer", minimum: 0, maximum: 3 }, item: { ...itemSchema, nullable: true } },
        },
      },
    },
    (request) =>
      asPlayer(request, async (tx, player) => {
        const { position, item } = request.body;
        if (position >= player.belt_size) throw new HttpError(409, "Cette poche n'est pas encore débloquée.");
        await tx.query("DELETE FROM belt_slots WHERE user_id = $1 AND position = $2", [player.user_id, position]);
        if (item) {
          const { items, belt } = await bag(tx, player);
          const worn = belt.filter((b) => b === item).length;
          if (!itemInfo(item)?.playable) throw new HttpError(422, "Cet objet ne s'utilise pas pendant une partie.");
          if ((items[item] ?? 0) <= worn) throw new HttpError(409, "Vous n'avez pas assez de cet objet.");
          if (worn >= beltLimit(item)) throw new HttpError(409, "Vous ne pouvez pas en emporter davantage.");
          await tx.query("INSERT INTO belt_slots (user_id, position, item) VALUES ($1, $2, $3)", [player.user_id, position, item]);
        }
        return bag(tx, player);
      }),
  );

  app.get("/api/grimoire", (request) =>
    asPlayer(request, async (tx, player) => {
      const mine = await tx.query<{ recipe: string; uses: number }>("SELECT recipe, uses FROM player_recipes WHERE user_id = $1 AND known", [player.user_id]);
      const active = await currentQuest(tx, player.user_id);
      const lent = lentRecipes(active).map((recipe) => ({ recipe, uses: 0 }));
      const ranks = await tx.query<{ category: string; points: number }>("SELECT category, points FROM recipe_ranks WHERE user_id = $1", [player.user_id]);
      return {
        total: recipes.length,
        cauldronHere: findPlace(player.place_id).cauldron,
        keeper: keeperFace(keeperOnDuty(player, active?.quest.id ?? null)),
        ranks: rankList(ranks.rows),
        recipes: [...lent, ...mine.rows.filter((r) => !lent.some((l) => l.recipe === r.recipe))]
          .map(({ recipe: id, uses }, i) => {
            const recipe = recipeById.get(id)!;
            const { name, school, category, description, flavor, needs, result } = recipe;
            return { id, name, school, category: categoryName(category), description, flavor, needs, result: result.type === "add" ? { item: result.item, quantity: result.quantity } : null, uses, lent: i < lent.length, forbidden: i >= lent.length && isForbidden(recipe, player.school), rankChance: rankChance(uses) };
          })
          .sort((a, b) => Number(b.lent) - Number(a.lent) || a.name.localeCompare(b.name, "fr")),
      };
    }),
  );

  app.post<{ Body: { ingredients: Quantities } }>(
    "/api/cauldron",
    {
      schema: {
        body: {
          type: "object",
          required: ["ingredients"],
          additionalProperties: false,
          properties: {
            ingredients: {
              type: "object",
              minProperties: 1,
              maxProperties: 100,
              propertyNames: itemSchema,
              additionalProperties: { type: "integer", minimum: 1, maximum: 999 },
            },
          },
        },
      },
    },
    (request) =>
      asPlayer(request, async (tx, player) => {
        const { ingredients } = request.body;
        for (const item of Object.keys(ingredients)) {
          const info = itemInfo(item);
          if (!info?.cauldron || !info.inventory) throw new HttpError(422, "Cet objet ne va pas dans le chaudron.");
        }
        if (!findPlace(player.place_id).cauldron) throw new HttpError(409, "Il n'y a pas de chaudron ici. Allez à la salle des chaudrons, au Donjon K.");
        const keeper = keeperOnDuty(player, (await currentQuest(tx, player.user_id))?.quest.id ?? null);
        const outcome = await brew(tx, player, ingredients);
        return { ...outcome, remark: remarkOn(keeper, outcome), ...(outcome.success && outcome.forQuest && (await talkAfterRecipe(tx, player, outcome.recipeId))) };
      }),
  );

  /** Valide le passage au niveau suivant, avec une recette en récompense. */
  app.post<{ Body: { recipe: string | null } }>(
    "/api/grade",
    {
      schema: {
        body: { type: "object", required: ["recipe"], additionalProperties: false, properties: { recipe: { ...itemSchema, nullable: true } } },
      },
    },
    (request) =>
      asPlayer(request, async (tx, player) => {
        const { recipe } = request.body;
        const options = player.grade_choice;
        if (!options) throw new HttpError(409, "Il vous faut plus d'expérience pour passer au niveau suivant.");
        if (options.length ? !recipe || !options.includes(recipe) : recipe) throw new HttpError(422, "Choisissez une des recettes proposées.");
        await tx.query("UPDATE players SET grade = grade + 1, grade_choice = NULL WHERE user_id = $1", [player.user_id]);
        await change(tx, player.user_id, { xp: -xpNeeded(player.grade)! }, `grade:${player.grade + 1}`);
        // Avant la recette choisie, pour offrir celle que la page a annoncée.
        const gift = await schoolGift(tx, player, player.grade + 1);
        for (const id of new Set([gift?.id, recipe])) if (id) await learnRecipe(tx, player.user_id, id);
        await prepareGrade(tx, player.user_id);
        return { grade: player.grade + 1 };
      }),
  );
}
