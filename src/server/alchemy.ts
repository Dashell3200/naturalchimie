import { randomInt } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ServerConfig } from "./config.ts";
import { transaction, type Db, type Tx } from "./db.ts";
import { HttpError } from "./errors.ts";
import { changeFace } from "./face.ts";
import { elements, itemInfo, itemName } from "./items.ts";
import { drawUnknownRecipes, learnRecipe, prepareGrade, rankChance, rankList, rankOf, xpNeeded } from "./progress.ts";
import { findRecipe, isForbidden, recipeById, recipes, type FaceChange, type Recipe, type Result } from "./recipes.ts";
import { change, lockPlayer, readBelt, readInventory, type Player, type Quantities } from "./wallet.ts";

const HOUR_MS = 3_600_000;
const SPIRIT_HOURS: Record<string, number> = { pkav: 120, apav: 720, gmav: 720, jzav: 720, skav: 720 };
/** Nombre d'exemplaires d'un même objet dans la ceinture. */
const beltLimit = (item: string) => ({ Empty: 4, PolarBomb: 2 })[item] ?? 1;

// Couleurs des tenues citées dans les recettes. Celles des écoles arriveront avec elles (étape 3).
const GUILD_COLORS = ["blanc", "gris", "beige", "marron"];
const describe = (text: string) => text.replace(/::c_(\d)::/g, (_, i) => GUILD_COLORS[Number(i)]);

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
      /** Vrai si le gardien a confisqué le résultat d'une recette interdite. */
      confiscated: boolean;
      result: { type: Result["type"]; text: string; items: Quantities };
      rankUp: { category: string; rank: string } | null;
    };

/** Jette les ingrédients dans le chaudron. Ils sont perdus dans tous les cas. */
export async function brew(tx: Tx, player: Player, ingredients: Quantities, random: (n: number) => number = randomInt): Promise<CauldronOutcome> {
  const userId = player.user_id;
  await change(tx, userId, Object.fromEntries(Object.entries(ingredients).map(([item, n]) => [item, -n])), "cauldron");

  const { rows } = await tx.query<{ recipe: string; known: boolean; uses: number }>("SELECT * FROM player_recipes WHERE user_id = $1", [userId]);
  const mine = new Map(rows.map((r) => [r.recipe, r]));
  const found = findRecipe(ingredients, (id) => mine.get(id)?.known ?? false, random);
  if (!found) return { success: false };

  const { recipe, joker } = found;
  const keeperHere = !player.keeper_away_until || player.keeper_away_until <= new Date();
  const confiscated = keeperHere && isForbidden(recipe, null);
  const result = await applyResult(tx, player, recipe, joker, confiscated);
  await tx.query(
    `INSERT INTO player_recipes (user_id, recipe, uses) VALUES ($1, $2, 1)
     ON CONFLICT (user_id, recipe) DO UPDATE SET uses = player_recipes.uses + 1, known = player_recipes.known AND NOT $3`,
    [userId, recipe.id, recipe.flash],
  );

  let rankUp = null;
  if (random(100) < rankChance(mine.get(recipe.id)?.uses ?? 0)) {
    const { rows: [{ points }] } = await tx.query<{ points: number }>(
      `INSERT INTO recipe_ranks (user_id, category, points) VALUES ($1, $2, 1)
       ON CONFLICT (user_id, category) DO UPDATE SET points = recipe_ranks.points + 1 RETURNING points`,
      [userId, recipe.category],
    );
    if (rankOf(points).level > rankOf(points - 1).level) {
      const { category, rank } = rankList([{ category: recipe.category, points }]).find((r) => r.id === recipe.category)!;
      rankUp = { category, rank };
    }
  }
  return { success: true, recipe: recipe.name, confiscated, result: { type: recipe.result.type, ...result }, rankUp };
}

async function applyResult(tx: Tx, player: Player, recipe: Recipe, joker: string | null, confiscated: boolean): Promise<{ text: string; items: Quantities }> {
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
      if (!confiscated) await change(tx, userId, items, cause);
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
      await tx.query("DELETE FROM player_effects WHERE user_id = $1 AND effect = 'cthulo'", [userId]);
      return onlyText("L'entité démoniaque est bannie.");
  }
}

export function registerAlchemy(app: FastifyInstance, db: Db, config: ServerConfig, requireUser: (request: FastifyRequest) => Promise<number>) {
  /** Exécute une action dans une transaction, avec le joueur verrouillé. */
  const asPlayer = async <T>(request: FastifyRequest, run: (tx: Tx, player: Player) => Promise<T>) => {
    const userId = await requireUser(request);
    return transaction(db, async (tx) => run(tx, await lockPlayer(tx, userId, config.dailyTokens)));
  };
  const itemSchema = { type: "string", maxLength: 40 };

  const bag = async (tx: Tx, player: Player) => ({ items: await readInventory(tx, player.user_id), belt: await readBelt(tx, player) });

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
      const ranks = await tx.query<{ category: string; points: number }>("SELECT category, points FROM recipe_ranks WHERE user_id = $1", [player.user_id]);
      return {
        total: recipes.length,
        keeperAwayUntil: player.keeper_away_until && player.keeper_away_until > new Date() ? player.keeper_away_until : null,
        ranks: rankList(ranks.rows),
        recipes: mine.rows
          .map(({ recipe: id, uses }) => {
            const recipe = recipeById.get(id)!;
            const { name, category, description, flavor, needs } = recipe;
            return { id, name, category, description: describe(description), flavor, needs, uses, forbidden: isForbidden(recipe, null), rankChance: rankChance(uses) };
          })
          .sort((a, b) => a.name.localeCompare(b.name, "fr")),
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
              maxProperties: 20,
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
        return brew(tx, player, ingredients);
      }),
  );

  /** Le gardien des chaudrons vend une recette au hasard contre un pyram. */
  app.post("/api/recipes/random", (request) =>
    asPlayer(request, async (tx, player) => {
      const [recipe] = await drawUnknownRecipes(tx, player, 1);
      if (!recipe) throw new HttpError(409, "Vous possédez déjà toutes les recettes distribuées par la Guilde.");
      await change(tx, player.user_id, { tokens: -1 }, `buy:${recipe.id}`);
      await learnRecipe(tx, player.user_id, recipe.id);
      return { recipe: recipe.name };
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
        if (recipe) await learnRecipe(tx, player.user_id, recipe);
        await prepareGrade(tx, player.user_id);
        return { grade: player.grade + 1 };
      }),
  );
}
