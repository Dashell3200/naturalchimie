import type { FastifyInstance } from "fastify";
import { belongingImage, belongingInfo } from "./belongings.ts";
import { cupPerks, PRICE_FACTOR } from "./cup.ts";
import { explain, isTrue, parseCondition, type Condition, type Facts } from "./conditions.ts";
import { readFacts } from "./facts.ts";
import type { Tx } from "./db.ts";
import { faceOf } from "./dialogData.ts";
import { HttpError } from "./errors.ts";
import { itemInfo, itemName, readData } from "./items.ts";
import { drawUnknownRecipes, learnRecipe } from "./progress.ts";
import { RECIPE_CATEGORIES } from "./ranks.ts";
import { recipeById } from "./recipes.ts";
import { PUMPKIN_DEAL, trocDeals, trocPlace, type Deal } from "./troc.ts";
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
  /** Nom du dessin du marchand dans l'archive. */
  look: string;
  place: string | null;
  condition: string | null;
  sell: { ratio: number; products: string };
  products: RawProduct[];
};

/** Articles dont le contenu n'est pas un simple objet. */
const SPECIALS: Record<string, { name: string; description: string; category?: string; belonging?: string; pocket?: true }> = {
  RandomRecipe: { name: "Recette au hasard", description: "Une recette que vous n'avez pas encore, toutes catégories confondues." },
  RandomElem: { name: "Recette élémentaire au hasard", description: "Une recette pour créer des éléments.", category: "elem" },
  RandomMorph: { name: "Recette cosmétique au hasard", description: "Une recette pour transformer son corps.", category: "morph" },
  RandomStupid: { name: "Recette d'inutilité publique au hasard", description: "Une recette inclassable.", category: "stupid" },
  RandomCloth: { name: "Recette vestimentaire au hasard", description: "Une recette pour changer de tenue.", category: "cloth" },
  RandomObject: { name: "Recette de combat alchimique au hasard", description: "Une recette pour créer un objet magique.", category: "object" },
  SlotA: { name: "Poche de ceinture", description: "Une poche de plus pour emporter un objet magique en partie.", belonging: "slotb", pocket: true },
  SlotB: { name: "Poche de ceinture des transmuteurs", description: "Une poche de plus pour emporter un objet magique en partie.", belonging: "slotrk", pocket: true },
};
/** Le transmuteur vend sous le nom « Pa » les chaussettes qui ajoutent un point de déplacement. */
const SOCKS = { merchant: "rank", id: "Pa", belonging: "morepa" };
/** Le journal de ce remake est gratuit : personne ne le vend. */
const isSoldNow = (p: RawProduct) => p.id !== "NewsPaper";
/** Il change de lieu et d'échanges chaque jour. */
const TROC = "troc";

/** Lots repris par les marchands : 5 potions vertes d'un coup, puis de moins en moins. */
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
      if (!price) throw new Error(`objet sans prix chez ${m.id} : ${item}`);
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

/** Nom affiché, et ce que le joueur possède définitivement après l'achat. */
function describeProduct(merchant: string, p: RawProduct): { name: string; description: string; belonging: string | null; image: string | null } {
  const belonging = merchant === SOCKS.merchant && p.id === SOCKS.id ? SOCKS.belonging : p.type === "col" || p.type === "fx" ? p.id : null;
  if (belonging) return { name: belongingInfo.get(belonging)!.name, description: belongingInfo.get(belonging)!.description, belonging, image: belongingImage(belonging) };
  if (p.type === "special") {
    const special = SPECIALS[p.id];
    if (!special) throw new Error(`article inconnu chez ${merchant} : ${p.id}`);
    return { name: special.name, description: special.description, belonging: special.belonging ?? null, image: special.category ? recipeImage(special.category) : `/shop/${special.pocket ? "slot" : "recipe_random"}.png` };
  }
  if (p.type === "recipe") {
    const { name, description, category } = recipeById.get(p.id)!;
    return { name: `Recette : ${name}`, description, belonging: null, image: recipeImage(category) };
  }
  return { name: itemName(p.id), description: "", belonging: null, image: null };
}

/** null pour Chouettex, qui livre partout. */
const placeOf = (m: Merchant) => (m.id === TROC ? trocPlace() : m.place);
const isHere = (m: Merchant, player: Player) => [null, player.place_id].includes(placeOf(m));
/** Échange du jour, présenté comme un article gratuit qu'on paie en éléments. */
const dealProduct = ({ id, item, quantity, wants }: Deal): Product => ({
  id, type: "troc", item, tokens: 0, gold: 0, quantity, max: 1, perDay: 1, condition: null, visible: null, wants, name: itemName(item), description: "", belonging: null, image: null,
});
/** L'archive ne montre l'échange de courges que pendant la fête, à ceux qui en ont pris l'apparence. */
const pumpkinProduct: Product = {
  ...dealProduct(PUMPKIN_DEAL),
  visible: parseCondition(readData<RawMerchant[]>("merchants").find((m) => m.id === TROC)!.products.find((p) => p.id === PUMPKIN_DEAL.id)!.visible!),
};
const lockedReason = (condition: Condition | null, facts: Facts) =>
  isTrue(condition, facts) ? null : `Condition à remplir : ${explain(condition, facts) ?? "pas encore disponible"}.`;

/** Boutiques du lieu. Chouettex livre partout : son icône est déjà en haut de chaque page. */
export const listShops = (player: Player, facts: Facts) =>
  merchants
    .filter((m) => m.id !== "chx" && isHere(m, player))
    .map((m) => ({ id: m.id, name: m.name, closed: lockedReason(m.condition, facts) }));

async function openShop(tx: Tx, player: Player, id: string) {
  const merchant = merchants.find((m) => m.id === id);
  if (!merchant || !isHere(merchant, player)) throw new HttpError(404, "Cette boutique n'est pas ici.");
  const facts = await readFacts(tx, player);
  const closed = lockedReason(merchant.condition, facts);
  if (closed) throw new HttpError(409, closed);
  const known = await tx.query<{ recipe: string }>("SELECT recipe FROM player_recipes WHERE user_id = $1 AND known", [player.user_id]);
  const bought = await tx.query<{ product: string; quantity: number }>(
    "SELECT product, quantity FROM purchases WHERE user_id = $1 AND merchant = $2 AND day = (now() AT TIME ZONE 'Europe/Paris')::date",
    [player.user_id, id],
  );
  const recipes = new Set(known.rows.map((r) => r.recipe));
  const state = (p: Product) => {
    const today = bought.rows.find((r) => r.product === p.id)?.quantity ?? 0;
    return {
      owned: (p.type === "recipe" && recipes.has(p.id)) || (p.belonging !== null && facts.belongings.has(p.belonging)),
      locked: lockedReason(p.condition, facts),
      left: p.perDay === null ? null : Math.max(0, p.perDay - today),
    };
  };
  const discount = (await cupPerks(tx, player)).has("total") ? PRICE_FACTOR : 1;
  const products = (id === TROC ? [...trocDeals().map(dealProduct), pumpkinProduct] : merchant.products)
    .filter((p) => isTrue(p.visible, facts))
    .map((p) => ({ product: { ...p, gold: Math.ceil(p.gold * discount) }, ...state(p) }));
  return { merchant, products };
}

async function showShop(tx: Tx, player: Player, id: string) {
  const { merchant, products } = await openShop(tx, player, id);
  const { rows: [{ tokens, gold }] } = await tx.query<{ tokens: number; gold: number }>("SELECT tokens, gold FROM players WHERE user_id = $1", [player.user_id]);
  const items = await readInventory(tx, player.user_id);
  return {
    id: merchant.id,
    name: merchant.name,
    intro: merchant.intro,
    // Chouettex sert partout : on le reçoit là où l'on se trouve.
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

/** Donne l'article et renvoie une phrase qui dit ce que le joueur a reçu. */
async function deliver(tx: Tx, player: Player, p: Product, quantity: number, cause: string): Promise<string> {
  if (p.belonging) {
    await tx.query("INSERT INTO belongings (user_id, item) VALUES ($1, $2)", [player.user_id, p.belonging]);
    if (SPECIALS[p.id]?.pocket && !(await addPocket(tx, player.user_id))) throw new HttpError(409, "Votre ceinture a déjà toutes ses poches.");
    return p.name;
  }
  if (p.type === "recipe") {
    await learnRecipe(tx, player.user_id, p.id);
    return p.name;
  }
  if (p.type === "special") {
    const [recipe] = await drawUnknownRecipes(tx, player, 1, { category: SPECIALS[p.id].category });
    if (!recipe) throw new HttpError(409, "Vous possédez déjà toutes les recettes de ce genre.");
    await learnRecipe(tx, player.user_id, recipe.id);
    return `Recette : ${recipe.name}`;
  }
  await change(tx, player.user_id, { [p.item!]: p.quantity * quantity }, cause);
  return `${p.quantity * quantity} × ${p.name}`;
}

export function registerMerchants(app: FastifyInstance, asPlayer: AsPlayer) {
  const params = { type: "object", properties: { id: { type: "string", maxLength: 20 } } };
  const order = (name: string) => ({
    schema: {
      params,
      body: {
        type: "object",
        required: [name, "quantity"],
        additionalProperties: false,
        properties: { [name]: { type: "string", maxLength: 40 }, quantity: { type: "integer", minimum: 1, maximum: 1000 } },
      },
    },
  });

  app.get<{ Params: { id: string } }>("/api/shops/:id", { schema: { params } }, (request) =>
    asPlayer(request, (tx, player) => showShop(tx, player, request.params.id)),
  );

  app.post<{ Params: { id: string }; Body: { product: string; quantity: number } }>("/api/shops/:id/buy", order("product"), (request) =>
    asPlayer(request, async (tx, player) => {
      const { id } = request.params;
      const { quantity } = request.body;
      const found = (await openShop(tx, player, id)).products.find((p) => p.product.id === request.body.product);
      if (!found) throw new HttpError(404, "Cet article n'est pas en vente ici.");
      const { product, owned, locked, left } = found;
      if (owned) throw new HttpError(409, "Vous l'avez déjà.");
      if (locked) throw new HttpError(409, locked);
      if (quantity > (product.type === "art" ? product.max : 1)) throw new HttpError(422, `Pas plus de ${product.max} à la fois.`);
      if (left !== null && quantity > left) throw new HttpError(409, "Il n'y en a plus pour aujourd'hui. Revenez demain !");
      const cause = `shop:${id}:${product.id}`;
      await change(tx, player.user_id, { tokens: -product.tokens * quantity, gold: -product.gold * quantity }, cause);
      if (product.wants) await change(tx, player.user_id, Object.fromEntries(product.wants.map((w) => [w.item, -w.quantity])), cause);
      const received = await deliver(tx, player, product, quantity, cause);
      await tx.query(
        `INSERT INTO purchases (user_id, merchant, product, day, quantity) VALUES ($1, $2, $3, (now() AT TIME ZONE 'Europe/Paris')::date, $4)
         ON CONFLICT (user_id, merchant, product, day) DO UPDATE SET quantity = purchases.quantity + excluded.quantity`,
        [player.user_id, id, product.id, quantity],
      );
      return { received, shop: await showShop(tx, player, id) };
    }),
  );

  /** `quantity` compte des lots : cinq potions vertes forment un seul lot. */
  app.post<{ Params: { id: string }; Body: { item: string; quantity: number } }>("/api/shops/:id/sell", order("item"), (request) =>
    asPlayer(request, async (tx, player) => {
      const { id } = request.params;
      const { item, quantity } = request.body;
      const offer = (await openShop(tx, player, id)).merchant.buys.find((b) => b.item === item);
      if (!offer) throw new HttpError(409, "Ce marchand ne reprend pas cet objet.");
      const gold = offer.gold * quantity;
      await change(tx, player.user_id, { [item]: -offer.lot * quantity, gold }, `sell:${id}`);
      await count(tx, player.user_id, { ksell: gold });
      return { received: `${gold} kubor${gold > 1 ? "s" : ""}`, shop: await showShop(tx, player, id) };
    }),
  );
}
