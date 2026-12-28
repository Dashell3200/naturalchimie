import { amountOf } from "@naturalchimie/common/names.ts";
import { say } from "@naturalchimie/common/text.ts";
import { randomInt } from "node:crypto";
import type { ItemUse } from "@naturalchimie/common/contract.ts";
import type { Tx } from "../../core/db.ts";
import { drawUnknownRecipes, learnRecipe } from "../player/progress.ts";
import { pick } from "../../core/random.ts";
import { pickIndex } from "./recipes.ts";
import type { Player } from "../player/player.ts";
import type { Quantities } from "@naturalchimie/common/quantities.ts";
import { change } from "../player/wallet.ts";

// Contents of the surprise crates, according to Data.openSurprise. `size` is 0 (crate) or 1 (big crate).
const KINDS = [
  { pyram: 1, gold: 210, recipe: 130, artefact: 199, element: 410 },
  { pyram: 8, gold: 190, recipe: 150, artefact: 330, element: 250 },
];
const ARTEFACTS: [string, number][][] = [
  [["Pa", 1], ["Stamp", 5], ["Pa", 3], ["Stamp", 10], ["Protoplop(0)", 1], ["Jeseleet(0)", 1], ["Delorean(0)", 1], ["Detartrage", 1], ["Grenade(0)", 1], ["PolarBomb", 2], ["Destroyer", 1], ["Empty", 2]],
  [["Pa", 5], ["Protoplop(1)", 1], ["Alchimoth", 1], ["Dynamit(0)", 1], ["PearGrain(0)", 1], ["Jeseleet(1)", 1], ["PearGrain(1)", 1], ["Dollyxir(0)", 1], ["RazKroll", 1], ["Grenade(1)", 1], ["Wombat", 1], ["Catz", 1]],
  [["Catz", 2], ["Pa", 5], ["Patchinko", 1], ["MentorHand", 1], ["Dalton", 1], ["Pistonide", 1], ["Tejerkatum", 1], ["Dynamit(1)", 1], ["Dynamit(2)", 1]],
  [["Pa", 12], ["Teleport", 1], ["Pa", 6], ["Dollyxir(1)", 1], ["Dynamit(1)", 2], ["Dynamit(0)", 3], ["Alchimoth", 2], ["PearGrain(0)", 2], ["MentorHand", 1], ["Patchinko", 2]],
];
/** Recipes rarer and rarer depending on luck: frequency bounds in the archive. */
const RECIPE_RANGES = [[240, 300], [140, 260], [80, 200], [1, 160]];
const ELEMENTS = [
  [[], []],
  [[8, 9, 12, 13, 16, 17, 20, 21, 24, 25], [12, 13, 14, 16, 17, 18, 20, 21, 22, 24, 25, 26]],
  [[10, 12, 13, 14, 16, 17, 18, 20, 21, 22, 24, 25, 26], [11, 13, 14, 15, 17, 18, 19, 21, 22, 24, 25, 26, 27]],
  [[], [11, 14, 18, 23, 26, 15, 19, 22, 27]],
];

/** Opening luck, from 0 (ordinary) to 3 (exceptional). */
function drawLuck(size: number): number {
  const r = randomInt(100);
  if (size === 0) return r === 0 ? 2 : r < 11 ? 1 : 0;
  return r === 0 ? 3 : r < 16 ? 2 : r < 70 ? 1 : 0;
}

function drawElements(size: number, luck: number): Quantities {
  const list = ELEMENTS[luck][size];
  const element = luck === 0 ? (size === 0 ? randomInt(8) : 7 + randomInt(4)) : pick(list);
  const bonus = randomInt(100);
  const quantity = [
    () => 5 + randomInt(Math.max(1, 16 - element * 2 + randomInt(2))),
    () => 1 + (bonus < 20 ? 1 : 0) + (size === 1 ? randomInt(3) : 0),
    () => 1 + (bonus < 20 ? randomInt(3) : 0),
    () => (list.indexOf(element) < 5 ? 2 + randomInt(4) : 1 + (bonus < 30 ? 1 : 0)),
  ][luck]();
  return { [`Elt(${element})`]: quantity };
}

/** Opens a crate, gives its contents and tells about them. The crate itself has already been removed from the inventory. */
export async function openSurprise(tx: Tx, player: Player, size: number): Promise<ItemUse> {
  const luck = drawLuck(size);
  const factor = size === 1 && luck === 0 && randomInt(100) < 20 ? 2 : 1;
  const weights = { ...KINDS[size], ...(size === 0 && luck < 2 && { pyram: 0 }) };
  const kind = Object.keys(weights)[pickIndex(Object.values(weights))];
  const cause = `surprise:${size}`;
  const gold = async (amount: number) => {
    await change(tx, player.user_id, { gold: amount }, cause);
    return { text: say("events.kubors", { n: amount }), items: {} };
  };

  if (kind === "pyram") {
    const tokens = luck < 2 ? 1 : luck - 1 + randomInt(2);
    await change(tx, player.user_id, { tokens }, cause);
    return { text: say("events.pyrams", { n: tokens }), items: {} };
  }
  if (kind === "gold") {
    const amount = [3 + randomInt(12), 50 + randomInt(70), 120 + randomInt(120), 200 + randomInt(105)][luck];
    return gold(amount * 10 * factor);
  }
  if (kind === "recipe") {
    const [minWeight, maxWeight] = RECIPE_RANGES[luck];
    const [recipe] = [...(await drawUnknownRecipes(tx, player, 1, { minWeight, maxWeight })), ...(await drawUnknownRecipes(tx, player, 1))];
    if (!recipe) return gold(400 + randomInt(800));
    await learnRecipe(tx, player.user_id, recipe.id);
    return { text: say("events.recipe", { recipe: recipe.name }), items: {} };
  }
  let items: Quantities;
  if (kind === "artefact") {
    const [item, quantity] = pick(ARTEFACTS[luck]);
    items = { [item === "Destroyer" ? `Destroyer(${randomInt(8)})` : item]: quantity * factor };
  } else {
    items = Object.fromEntries(Object.entries(drawElements(size, luck)).map(([item, n]) => [item, n * factor]));
  }
  await change(tx, player.user_id, items, cause);
  const [[item, quantity]] = Object.entries(items);
  return { text: amountOf(quantity, item), items };
}
