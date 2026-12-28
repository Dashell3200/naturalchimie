/** The Owl Wheel of Fortune, at Chouettex headquarters. The twelve cells come from Data.REF_WINS. */
import { say, type Text } from "@naturalchimie/common/text.ts";
import { WHEEL_PLACE } from "@naturalchimie/common/landmarks.ts";
import type { Prize, Spin, Wheel } from "@naturalchimie/common/contract.ts";
import { acquire, lose, readBelongings } from "./belongings.ts";
import type { Tx } from "./db.ts";
import { HttpError } from "./errors.ts";
import { drawUnknownRecipes, learnRecipe } from "./progress.ts";
import type { AsPlayer } from "./asPlayer.ts";
import { count } from "./counters.ts";
import { changeFacePart, type Player } from "./player.ts";
import type { Quantities } from "@naturalchimie/common/quantities.ts";
import { pick } from "./random.ts";
import type { App } from "./routes.ts";
import { addPocket, change, readInventory } from "./wallet.ts";

const OWL = "GodFather";
const SLICES = ["pyram1", "pyram1", "pyram3", "pyram5", "slot", "pa", "pa", "recipe", "elt_earth", "elt_water", "elt_fire", "elt_wind"] as const satisfies Prize[];

const PYRAMS = { pyram1: [1, say("events.wheel.pyram1")], pyram3: [3, say("events.wheel.pyram3")], pyram5: [5, say("events.wheel.pyram5")] } as const;
/** The two rarest elements of each family. */
const ELEMENTS = {
  elt_water: [[14, 15], say("events.wheel.water")],
  elt_fire: [[18, 19], say("events.wheel.fire")],
  elt_earth: [[22, 23], say("events.wheel.earth")],
  elt_wind: [[26, 27], say("events.wheel.wind")],
} as const;
const POTIONS = 5;
/** Quarters of the promotional pocket: each replaces the previous one, the last is the whole pocket. */
const POCKET = ["gfsa", "gfsb", "gfsc", "gfsd"];
const HAT = 14;
const CHOUETTEX_HAT = 1;

type Won = { text: Text; items: Quantities };

async function giveQuarter(tx: Tx, player: Player): Promise<Won | null> {
  const owned = await readBelongings(tx, player.user_id);
  const next = POCKET[POCKET.findIndex((part) => owned.has(part)) + 1];
  if (!next) return null;
  await lose(tx, player.user_id, ...POCKET);
  await acquire(tx, player.user_id, next);
  if (next !== POCKET.at(-1)) return { text: say("events.wheel.quarter"), items: {} };
  await addPocket(tx, player.user_id);
  return { text: say("events.wheel.lastQuarter"), items: {} };
}

async function givePrize(tx: Tx, player: Player, prize: Prize): Promise<Won> {
  const receive = async (text: Text, items: Quantities): Promise<Won> => {
    await change(tx, player.user_id, items, `wheel:${prize}`);
    return { text, items };
  };
  switch (prize) {
    case "pyram1": case "pyram3": case "pyram5": return receive(PYRAMS[prize][1], { tokens: PYRAMS[prize][0] });
    case "pa": return receive(say("events.wheel.potions"), { Pa: POTIONS });
    case "slot": return (await giveQuarter(tx, player)) ?? receive(say("events.wheel.pocketOwned"), { tokens: 1 });
    case "recipe": {
      const [recipe] = await drawUnknownRecipes(tx, player, 1);
      if (!recipe) return receive(say("events.wheel.recipesOwned"), { tokens: 1 });
      await learnRecipe(tx, player.user_id, recipe.id);
      return { text: say("events.wheel.recipe", { recipe: recipe.name }), items: {} };
    }
    default: {
      const [elements, text] = ELEMENTS[prize];
      return receive(text, { [`Elt(${pick<number>(elements)})`]: 1 });
    }
  }
}

const requireWheel = (player: Player) => {
  if (player.place_id !== WHEEL_PLACE) throw new HttpError(409, say("errors.noWheelHere"));
};

/** Spends a golden owl. `hat`: the promo cap is given to whoever is not wearing it. */
export async function spin(tx: Tx, player: Player, prize: Prize = pick(SLICES)) {
  requireWheel(player);
  await change(tx, player.user_id, { [OWL]: -1 }, "wheel");
  const won = await givePrize(tx, player, prize);
  const hat = player.face[HAT] !== CHOUETTEX_HAT;
  if (hat) {
    await changeFacePart(tx, player, HAT, CHOUETTEX_HAT);
    await count(tx, player.user_id, { gfcas: 1 });
  }
  return { prize, ...won, hat };
}

export function registerWheel(app: App, asPlayer: AsPlayer) {
  const owls = async (tx: Tx, player: Player) => (await readInventory(tx, player.user_id))[OWL] ?? 0;

  app.get("/api/wheel", (request) =>
    asPlayer<Wheel>(request, async (tx, player) => {
      requireWheel(player);
      return { owls: await owls(tx, player) };
    }),
  );
  app.post("/api/wheel/spin", (request) =>
    asPlayer<Spin>(request, async (tx, player) => ({ ...(await spin(tx, player)), owls: await owls(tx, player) })),
  );
}
