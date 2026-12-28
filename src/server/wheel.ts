/** La Chouette Roue de la Chance, au siège de Chouettex. Les douze cases viennent de Data.REF_WINS. */
import { randomInt } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { Tx } from "./db.ts";
import { HttpError } from "./errors.ts";
import { drawUnknownRecipes, learnRecipe } from "./progress.ts";
import type { AsPlayer } from "./asPlayer.ts";
import { count } from "./counters.ts";
import type { Player } from "./player.ts";
import type { Quantities } from "../quantities.ts";
import { addPocket, change, readInventory } from "./wallet.ts";

export const WHEEL_PLACE = "chouet";
const OWL = "GodFather";
const SLICES = ["pyram1", "pyram1", "pyram3", "pyram5", "slot", "pa", "pa", "recipe", "elt_earth", "elt_water", "elt_fire", "elt_wind"] as const;
export type Prize = (typeof SLICES)[number];

const PYRAMS = { pyram1: [1, "un pyram"], pyram3: [3, "trois pyrams"], pyram5: [5, "cinq pyrams"] } as const;
/** Les deux éléments les plus rares de chaque famille. */
const ELEMENTS = {
  elt_water: [[14, 15], "un élément rare de l'eau"],
  elt_fire: [[18, 19], "un élément rare du feu"],
  elt_earth: [[22, 23], "un élément rare de la terre"],
  elt_wind: [[26, 27], "un élément rare du vent"],
} as const;
const POTIONS = 5;
/** Quarts de la poche promotionnelle : chacun remplace le précédent, le dernier est la poche entière. */
const POCKET = ["gfsa", "gfsb", "gfsc", "gfsd"];
const HAT = 14;
const CHOUETTEX_HAT = 1;

type Won = { text: string; items: Quantities };

async function giveQuarter(tx: Tx, player: Player): Promise<Won | null> {
  const { rows: [owned] } = await tx.query<{ item: string }>("SELECT item FROM belongings WHERE user_id = $1 AND item = ANY($2)", [player.user_id, POCKET]);
  const next = POCKET[owned ? POCKET.indexOf(owned.item) + 1 : 0];
  if (!next) return null;
  await tx.query("DELETE FROM belongings WHERE user_id = $1 AND item = ANY($2)", [player.user_id, POCKET]);
  await tx.query("INSERT INTO belongings (user_id, item) VALUES ($1, $2)", [player.user_id, next]);
  if (next !== POCKET.at(-1)) return { text: "un quart de poche", items: {} };
  await addPocket(tx, player.user_id);
  return { text: "un quart de poche, qui complète votre poche de ceinture", items: {} };
}

async function givePrize(tx: Tx, player: Player, prize: Prize): Promise<Won> {
  const receive = async (text: string, items: Quantities): Promise<Won> => {
    await change(tx, player.user_id, items, `wheel:${prize}`);
    return { text, items };
  };
  switch (prize) {
    case "pyram1": case "pyram3": case "pyram5": return receive(PYRAMS[prize][1], { tokens: PYRAMS[prize][0] });
    case "pa": return receive("un lot de potions de vigueur", { Pa: POTIONS });
    case "slot": return (await giveQuarter(tx, player)) ?? receive("un pyram (vous avez déjà votre poche)", { tokens: 1 });
    case "recipe": {
      const [recipe] = await drawUnknownRecipes(tx, player, 1);
      if (!recipe) return receive("un pyram (vous avez déjà toutes les recettes)", { tokens: 1 });
      await learnRecipe(tx, player.user_id, recipe.id);
      return { text: `une recette alchimique : « ${recipe.name} »`, items: {} };
    }
    default: {
      const [elements, text] = ELEMENTS[prize];
      return receive(text, { [`Elt(${elements[randomInt(elements.length)]})`]: 1 });
    }
  }
}

const requireWheel = (player: Player) => {
  if (player.place_id !== WHEEL_PLACE) throw new HttpError(409, "La Chouette Roue de la Chance se trouve au siège de Chouettex.");
};

/** Dépense une chouette d'or. `hat` : la casquette promo est offerte à qui ne la porte pas. */
export async function spin(tx: Tx, player: Player, prize: Prize = SLICES[randomInt(SLICES.length)]) {
  requireWheel(player);
  await change(tx, player.user_id, { [OWL]: -1 }, "wheel");
  const won = await givePrize(tx, player, prize);
  const hat = player.face[HAT] !== CHOUETTEX_HAT;
  if (hat) {
    await tx.query("UPDATE players SET face[$2] = $3 WHERE user_id = $1", [player.user_id, HAT + 1, CHOUETTEX_HAT]);
    await count(tx, player.user_id, { gfcas: 1 });
  }
  return { prize, ...won, hat };
}

export function registerWheel(app: FastifyInstance, asPlayer: AsPlayer) {
  const owls = async (tx: Tx, player: Player) => (await readInventory(tx, player.user_id))[OWL] ?? 0;

  app.get("/api/wheel", (request) =>
    asPlayer(request, async (tx, player) => {
      requireWheel(player);
      return { owls: await owls(tx, player) };
    }),
  );
  app.post("/api/wheel/spin", (request) =>
    asPlayer(request, async (tx, player) => ({ ...(await spin(tx, player)), owls: await owls(tx, player) })),
  );
}
