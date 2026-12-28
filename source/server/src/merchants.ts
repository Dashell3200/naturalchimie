import { amountOf, itemName, recipeWon, shopName } from "@naturalchimie/common/names.ts";
import { say, type Text } from "@naturalchimie/common/text.ts";
import { MAX_LOTS } from "@naturalchimie/common/limits.ts";
import type { Purchase, Shop } from "@naturalchimie/common/contract.ts";
import { acquire, belongingImage, belongingInfo } from "./belongings.ts";
import { parisDay } from "./calendar.ts";
import { cupPerks, PRICE_FACTOR } from "./cup.ts";
import { explain, isTrue, parseCondition, type Condition, type Facts } from "./conditions.ts";
import { readFacts } from "./facts.ts";
import type { Tx } from "./db.ts";
import { faceOf } from "./dialogData.ts";
import { HttpError } from "./errors.ts";
import { itemInfo, readData } from "./items.ts";
import { drawUnknownRecipes, learnRecipe, knownRecipes } from "./progress.ts";
import { RECIPE_CATEGORIES } from "./ranks.ts";
import { recipeById } from "./recipes.ts";
import { integer, ITEM, object, text, type App } from "./routes.ts";
import { PUMPKIN_DEAL, barterDeals, barterPlace, type Deal } from "./barter.ts";
import type { AsPlayer } from "./asPlayer.ts";
import { count } from "./counters.ts";
import type { Player } from "./player.ts";
import { addPocket, change, readInventory } from "./wallet.ts";

type RawProduct = {
  id: string;
  type: "art" | "recipe" | "col" | "fx" | "special" | "troc";
  tokens: number;
  gold: number;
  quantity: number;
  max: number;
  perDay: number | null;
  condition: string | null;
  visible: string | null;
};
type RawMerchant = {
  id: string;
  name: string;
  intro: string;
  /** Name of the merchant's drawing in the archive. */
  look: string;
  place: string | null;
  condition: string | null;
  sell: { ratio: number; products: string };
  products: RawProduct[];
};

/** Articles whose content is not a plain item. */
const SPECIALS: Record<string, { name: Text; description: Text; category?: string; belonging?: string; pocket?: true }> = {
  RandomRecipe: { name: say("events.special.RandomRecipe.name"), description: say("events.special.RandomRecipe.description") },
  RandomElem: { name: say("events.special.RandomElem.name"), description: say("events.special.RandomElem.description"), category: "elem" },
  RandomMorph: { name: say("events.special.RandomMorph.name"), description: say("events.special.RandomMorph.description"), category: "morph" },
  RandomStupid: { name: say("events.special.RandomStupid.name"), description: say("events.special.RandomStupid.description"), category: "stupid" },
  RandomCloth: { name: say("events.special.RandomCloth.name"), description: say("events.special.RandomCloth.description"), category: "cloth" },
  RandomObject: { name: say("events.special.RandomObject.name"), description: say("events.special.RandomObject.description"), category: "object" },
  SlotA: { name: say("events.special.SlotA.name"), description: say("events.special.SlotA.description"), belonging: "slotb", pocket: true },
  SlotB: { name: say("events.special.SlotB.name"), description: say("events.special.SlotB.description"), belonging: "slotrk", pocket: true },
};
/** The transmuter sells under the name « Pa » the socks that add a movement point. */
const SOCKS = { merchant: "rank", id: "Pa", belonging: "morepa" };
/** This remake's newspaper is free: nobody sells it. */
const isSoldNow = (p: RawProduct) => p.id !== "NewsPaper";
/** It changes place and trades every day. */
const BARTER = "troc";

/** Batches the merchants buy back: 5 green potions at once, then fewer and fewer. */
const COMMON_LOTS = [5, 3, 2];
function sellableItems(source: string): { item: string; lot: number }[] {
  const common = Array.from({ length: 12 }, (_, i) => ({ item: `Elt(${i})`, lot: COMMON_LOTS[i] ?? 1 }));
  const rare = Array.from({ length: 16 }, (_, i) => ({ item: `Elt(${i + 12})`, lot: 1 }));
  return source.split(";").filter(Boolean).flatMap((entry) => {
    if (entry === "default") return common;
    if (entry === "allElements") return [...common, ...rare];
    return [{ item: entry, lot: 1 }];
  });
}

export const merchants = readData<RawMerchant[]>("merchants")
  .map((m) => ({
    ...m,
    condition: m.condition ? parseCondition(m.condition) : null,
    buys: sellableItems(m.sell.products).map(({ item, lot }) => {
      const price = itemInfo(item)?.price;
      if (!price) throw new Error(`item without a price at ${m.id}: ${item}`);
      return { item, lot, gold: Math.max(1, Math.trunc(price * m.sell.ratio)) };
    }),
    products: m.products.filter((p) => isSoldNow(p) && p.type !== "troc").map((p) => ({
      ...p,
      wants: null as Deal["wants"] | null,
      condition: p.condition ? parseCondition(p.condition) : null,
      visible: p.visible ? parseCondition(p.visible) : null,
      item: p.type === "art" ? p.id : null,
      ...describeProduct(m.id, p),
    })),
  }));
type Merchant = (typeof merchants)[number];
type Product = Merchant["products"][number];

function recipeImage(category: string) {
  return `/skin/recipe_${RECIPE_CATEGORIES.indexOf(category)}.png`;
}

/** Displayed name, and what the player owns permanently after the purchase. */
function describeProduct(merchant: string, p: RawProduct): { name: Text; description: Text | null; belonging: string | null; image: string | null } {
  const belonging = merchant === SOCKS.merchant && p.id === SOCKS.id ? SOCKS.belonging : p.type === "col" || p.type === "fx" ? p.id : null;
  if (belonging) return { name: belongingInfo.get(belonging)!.name, description: belongingInfo.get(belonging)!.description, belonging, image: belongingImage(belonging) };
  if (p.type === "special") {
    const special = SPECIALS[p.id];
    if (!special) throw new Error(`unknown product at ${merchant} : ${p.id}`);
    return { name: special.name, description: special.description, belonging: special.belonging ?? null, image: special.category ? recipeImage(special.category) : `/shop/${special.pocket ? "slot" : "recipe_random"}.png` };
  }
  if (p.type === "recipe") {
    const { description, category } = recipeById.get(p.id)!;
    return { name: recipeWon(p.id), description, belonging: null, image: recipeImage(category) };
  }
  return { name: itemName(p.id), description: null, belonging: null, image: null };
}

/** null for Chouettex, who delivers everywhere. */
const placeOf = (m: Merchant) => (m.id === BARTER ? barterPlace() : m.place);
const isHere = (m: Merchant, player: Player) => [null, player.place_id].includes(placeOf(m));
/** Trade of the day, presented as a free article paid for in elements. */
const dealProduct = ({ id, item, quantity, wants }: Deal): Product => ({
  id, type: "troc", item, tokens: 0, gold: 0, quantity, max: 1, perDay: 1, condition: null, visible: null, wants, name: itemName(item), description: null, belonging: null, image: null,
});
/** The archive only shows the pumpkin trade during the festival, to those who have taken on a pumpkin's appearance. */
const pumpkinProduct: Product = {
  ...dealProduct(PUMPKIN_DEAL),
  visible: parseCondition(readData<RawMerchant[]>("merchants").find((m) => m.id === BARTER)!.products.find((p) => p.id === PUMPKIN_DEAL.id)!.visible!),
};
const missing = (reason: Text | null) => (reason ? say("errors.locked", { reason }) : say("errors.notYet"));
const lockedReason = (condition: Condition | null, facts: Facts) =>
  isTrue(condition, facts) ? null : missing(explain(condition, facts));

/** Shops of the place. Chouettex delivers everywhere: its icon is already at the top of every page. */
export const listShops = (player: Player, facts: Facts) =>
  merchants
    .filter((m) => m.id !== "chx" && isHere(m, player))
    .map((m) => ({ id: m.id, name: shopName(m.id), closed: lockedReason(m.condition, facts) }));

async function openShop(tx: Tx, player: Player, id: string) {
  const merchant = merchants.find((m) => m.id === id);
  if (!merchant || !isHere(merchant, player)) throw new HttpError(404, say("errors.noShopHere"));
  const facts = await readFacts(tx, player);
  const closed = lockedReason(merchant.condition, facts);
  if (closed) throw new HttpError(409, closed);
  const bought = await tx.query<{ product: string; quantity: number }>(
    "SELECT product, quantity FROM purchases WHERE user_id = $1 AND merchant = $2 AND day = $3",
    [player.user_id, id, parisDay()],
  );
  const recipes = await knownRecipes(tx, player.user_id);
  const state = (p: Product) => {
    const today = bought.rows.find((r) => r.product === p.id)?.quantity ?? 0;
    return {
      owned: (p.type === "recipe" && recipes.has(p.id)) || (p.belonging !== null && facts.belongings.has(p.belonging)),
      locked: lockedReason(p.condition, facts),
      left: p.perDay === null ? null : Math.max(0, p.perDay - today),
    };
  };
  const discount = (await cupPerks(tx, player)).has("total") ? PRICE_FACTOR : 1;
  const products = (id === BARTER ? [...barterDeals().map(dealProduct), pumpkinProduct] : merchant.products)
    .filter((p) => isTrue(p.visible, facts))
    .map((p) => ({ product: { ...p, gold: Math.ceil(p.gold * discount) }, ...state(p) }));
  return { merchant, products };
}

async function showShop(tx: Tx, player: Player, id: string): Promise<Shop> {
  const { merchant, products } = await openShop(tx, player, id);
  const { rows: [{ tokens, gold }] } = await tx.query<{ tokens: number; gold: number }>("SELECT tokens, gold FROM players WHERE user_id = $1", [player.user_id]);
  const items = await readInventory(tx, player.user_id);
  return {
    id: merchant.id,
    name: shopName(merchant.id),
    intro: say(`shops.${merchant.id}`),
    // Chouettex serves everywhere: you receive it wherever you are.
    place: placeOf(merchant) ?? player.place_id,
    face: faceOf(merchant.look),
    tokens,
    gold,
    products: products.map(({ product: p, ...state }) => ({
      id: p.id,
      item: p.item,
      image: p.image,
      wants: p.wants && p.wants.map((w) => ({ ...w, stock: items[w.item] ?? 0 })),
      name: p.name,
      description: p.description,
      tokens: p.tokens,
      gold: p.gold,
      quantity: p.quantity,
      max: p.type === "art" ? p.max : 1,
      ...state,
    })),
    buys: merchant.buys.filter((b) => (items[b.item] ?? 0) >= b.lot).map((b) => ({ ...b, stock: items[b.item] })),
  };
}

/** Gives the article and says what the player received. */
async function deliver(tx: Tx, player: Player, p: Product, quantity: number, cause: string): Promise<Text> {
  if (p.belonging) {
    await acquire(tx, player.user_id, p.belonging);
    if (SPECIALS[p.id]?.pocket && !(await addPocket(tx, player.user_id))) throw new HttpError(409, say("errors.allPockets"));
    return p.name;
  }
  if (p.type === "recipe") {
    await learnRecipe(tx, player.user_id, p.id);
    return p.name;
  }
  if (p.type === "special") {
    const [recipe] = await drawUnknownRecipes(tx, player, 1, { category: SPECIALS[p.id].category });
    if (!recipe) throw new HttpError(409, say("errors.allRecipes"));
    await learnRecipe(tx, player.user_id, recipe.id);
    return recipeWon(recipe.id);
  }
  await change(tx, player.user_id, { [p.item!]: p.quantity * quantity }, cause);
  return amountOf(p.quantity * quantity, p.item!);
}

export function registerMerchants(app: App, asPlayer: AsPlayer) {
  const params = object({ id: text(20) });
  const quantity = integer(1, MAX_LOTS);

  app.get("/api/shops/:id", { schema: { params } }, (request) =>
    asPlayer(request, (tx, player) => showShop(tx, player, request.params.id)),
  );

  app.post("/api/shops/:id/buy", { schema: { params, body: object({ product: ITEM, quantity }) } }, (request) =>
    asPlayer<Purchase>(request, async (tx, player) => {
      const { id } = request.params;
      const { quantity } = request.body;
      const found = (await openShop(tx, player, id)).products.find((p) => p.product.id === request.body.product);
      if (!found) throw new HttpError(404, say("errors.notSold"));
      const { product, owned, locked, left } = found;
      if (owned) throw new HttpError(409, say("errors.alreadyOwned"));
      if (locked) throw new HttpError(409, locked);
      if (quantity > (product.type === "art" ? product.max : 1)) throw new HttpError(422, say("errors.tooManyAtOnce", { n: product.max }));
      if (left !== null && quantity > left) throw new HttpError(409, say("errors.soldOut"));
      const cause = `shop:${id}:${product.id}`;
      await change(tx, player.user_id, { tokens: -product.tokens * quantity, gold: -product.gold * quantity }, cause);
      if (product.wants) await change(tx, player.user_id, Object.fromEntries(product.wants.map((w) => [w.item, -w.quantity])), cause);
      const received = await deliver(tx, player, product, quantity, cause);
      await tx.query(
        `INSERT INTO purchases (user_id, merchant, product, day, quantity) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (user_id, merchant, product, day) DO UPDATE SET quantity = purchases.quantity + excluded.quantity`,
        [player.user_id, id, product.id, parisDay(), quantity],
      );
      return { received, shop: await showShop(tx, player, id) };
    }),
  );

  /** `quantity` counts batches: five green potions form a single batch. */
  app.post("/api/shops/:id/sell", { schema: { params, body: object({ item: ITEM, quantity }) } }, (request) =>
    asPlayer<Purchase>(request, async (tx, player) => {
      const { id } = request.params;
      const { item, quantity } = request.body;
      const offer = (await openShop(tx, player, id)).merchant.buys.find((b) => b.item === item);
      if (!offer) throw new HttpError(409, say("errors.notBought"));
      const gold = offer.gold * quantity;
      await change(tx, player.user_id, { [item]: -offer.lot * quantity, gold }, `sell:${id}`);
      await count(tx, player.user_id, { ksell: gold });
      return { received: say("events.kubors", { n: gold }), shop: await showShop(tx, player, id) };
    }),
  );
}
