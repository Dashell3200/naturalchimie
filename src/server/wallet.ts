import type { FastifyRequest } from "fastify";
import { cupPerks } from "./cup.ts";
import { transaction, type Db, type Tx } from "./db.ts";
import { HttpError } from "./errors.ts";
import { inventoryItems, isQuestObject, itemInfo, itemName } from "./items.ts";
import type { School } from "./schools.ts";
import { count, reach } from "./titles.ts";

/** Monnaies et expérience, rangées dans `players` ; le reste est dans `inventory_items`. */
const CURRENCIES = { gold: "kubors", tokens: "pyrams", xp: "points d'expérience" };
type Currency = keyof typeof CURRENCIES;
const CHRONIUM = "Elt(28)";
const isCurrency = (item: string): item is Currency => Object.hasOwn(CURRENCIES, item);

export type Quantities = Record<string, number>;

export type Player = {
  user_id: number;
  place_id: string;
  grade: number;
  xp: number;
  gold: number;
  tokens: number;
  belt_size: number;
  school: School;
  schools_left: number;
  /** Points de déplacement. */
  energy: number;
  grade_choice: string[] | null;
  keeper_away_until: Date | null;
  face: number[];
  /** Faux tant que le joueur n'a pas choisi son personnage. */
  face_chosen: boolean;
  /** Titre affiché, comme « quest:15 ». */
  title: string | null;
  /** Privé de parole jusqu'à cette date par un modérateur. */
  muted_until: Date | null;
  /** Délai après avoir quitté sa classe pendant une lutte. */
  no_class_until: Date | null;
  /** Semaine de coupe où le joueur a quitté une école. */
  left_school_week: number | null;
  /** Mode admin des essais : ne manque jamais de rien. */
  admin: boolean;
  /** Dernier objet transmuté, que la classe peut doubler. */
  last_brew: { item: string; quantity: number } | null;
};

/** Vrai quand une recette a fait fuir le gardien des chaudrons, jusqu'à la relève. */
export const isKeeperAway = (player: Player): boolean => player.keeper_away_until !== null && player.keeper_away_until > new Date();

/**
 * Ajoute (ou retire, si négatif) des quantités et écrit une ligne de journal pour chacune.
 * Échoue sans rien changer si le joueur n'a pas assez : la transaction est annulée.
 */
export async function change(tx: Tx, userId: number, deltas: Quantities, cause: string): Promise<void> {
  // Ordre fixe pour que deux transactions ne se bloquent jamais l'une l'autre.
  for (const [item, delta] of Object.entries(deltas).sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (delta === 0) continue;
    if (!Number.isInteger(delta)) throw new Error(`quantité invalide : ${item} ${delta}`);
    if (!isCurrency(item) && !itemInfo(item)?.inventory) throw new Error(`objet hors inventaire : ${item}`);

    let done;
    if (isCurrency(item)) {
      done = await tx.query<{ gold: number }>(`UPDATE players SET ${item} = ${item} + $2 WHERE user_id = $1 AND ${item} + $2 >= 0 RETURNING gold`, [userId, delta]);
      if (item === "gold" && delta > 0) await reach(tx, userId, "kubor", done.rows[0].gold);
    } else if (delta > 0) {
      done = await tx.query(
        `INSERT INTO inventory_items (user_id, item, quantity) VALUES ($1, $2, $3)
         ON CONFLICT (user_id, item) DO UPDATE SET quantity = inventory_items.quantity + excluded.quantity`,
        [userId, item, delta],
      );
    } else {
      done = await tx.query(
        "UPDATE inventory_items SET quantity = quantity + $3 WHERE user_id = $1 AND item = $2 AND quantity + $3 >= 0",
        [userId, item, delta],
      );
    }
    if (!done.rowCount) throw new HttpError(409, `Vous n'avez pas assez de ${isCurrency(item) ? CURRENCIES[item] : `« ${itemName(item)} »`}.`);
    if (item === CHRONIUM && delta > 0) await count(tx, userId, { echro: delta });
    await tx.query("INSERT INTO ledger (user_id, item, delta, cause) VALUES ($1, $2, $3, $4)", [userId, item, delta, cause]);
  }
}

/** Trois points de déplacement par jour, comme dans l'archive, un de plus avec les chaussettes anti ampoules et un avec la Coupe des écoles. */
const DAILY_ENERGY = 3;
export async function maxEnergy(tx: Tx, userId: number): Promise<number> {
  const { rowCount } = await tx.query("SELECT 1 FROM belongings WHERE user_id = $1 AND item = 'morepa'", [userId]);
  const { rows: [player] } = await tx.query<Player>("SELECT school, grade FROM players WHERE user_id = $1", [userId]);
  return DAILY_ENERGY + (rowCount ? 1 : 0) + ((await cupPerks(tx, player)).has("average") ? 1 : 0);
}
/** Rend tous ses points de déplacement au joueur, sans jamais lui en retirer. */
export const recover = async (tx: Tx, userId: number) =>
  tx.query("UPDATE players SET energy = greatest(energy, $2) WHERE user_id = $1", [userId, await maxEnergy(tx, userId)]);

/** Réserves du mode admin, refaites à chaque action. */
const ADMIN_STOCK = { gold: 50_000, tokens: 99, energy: 99, item: 99 };
/** Un destructeur précis n'existe que par la quête ou la recette qui le donne : le garder rendrait l'inventaire illisible. */
const ADMIN_ITEMS = inventoryItems.filter((id) => !isQuestObject(id) && !/^Destroyer\(\d/.test(id));
async function replenish(tx: Tx, userId: number): Promise<void> {
  await tx.query(
    `WITH old AS (SELECT gold, tokens FROM players WHERE user_id = $1),
       filled AS (UPDATE players SET gold = greatest(gold, $2), tokens = greatest(tokens, $3), energy = greatest(energy, $4) WHERE user_id = $1 RETURNING gold, tokens)
     INSERT INTO ledger (user_id, item, delta, cause)
       SELECT $1, item, delta, 'admin' FROM old, filled, LATERAL (VALUES ('gold', filled.gold - old.gold), ('tokens', filled.tokens - old.tokens)) AS v(item, delta) WHERE delta > 0`,
    [userId, ADMIN_STOCK.gold, ADMIN_STOCK.tokens, ADMIN_STOCK.energy],
  );
  // Sans passer par `change` : ces objets offerts ne doivent pas compter pour les titres.
  await tx.query(
    `WITH missing AS (
       SELECT id, $3 - coalesce(quantity, 0) AS delta FROM unnest($2::text[]) AS id LEFT JOIN inventory_items ON user_id = $1 AND item = id WHERE coalesce(quantity, 0) < $3
     ), filled AS (
       INSERT INTO inventory_items (user_id, item, quantity) SELECT $1, id, delta FROM missing
       ON CONFLICT (user_id, item) DO UPDATE SET quantity = inventory_items.quantity + excluded.quantity
     )
     INSERT INTO ledger (user_id, item, delta, cause) SELECT $1, id, delta, 'admin' FROM missing`,
    [userId, ADMIN_ITEMS, ADMIN_STOCK.item],
  );
}

/** Remet les pyrams et les points de déplacement du jour à niveau, sans jamais en retirer, et verrouille le joueur. */
export async function lockPlayer(tx: Tx, userId: number, dailyTokens: number): Promise<Player> {
  const read = async () => (await tx.query<Player & { stale: boolean }>(
    `SELECT *, tokens_refilled_on < (now() AT TIME ZONE 'Europe/Paris')::date AS stale
     FROM players WHERE user_id = $1 FOR UPDATE`,
    [userId],
  )).rows[0];
  const player = await read();
  if (player.admin) await replenish(tx, userId);
  if (!player.stale) return player.admin ? read() : player;
  await tx.query("UPDATE players SET tokens_refilled_on = (now() AT TIME ZONE 'Europe/Paris')::date WHERE user_id = $1", [userId]);
  await change(tx, userId, { tokens: Math.max(0, dailyTokens - (await read()).tokens) }, "daily");
  await recover(tx, userId);
  return read();
}

/** Exécute une action dans une transaction, avec le joueur connecté et verrouillé. */
export type AsPlayer = <T>(request: FastifyRequest, run: (tx: Tx, player: Player) => Promise<T>) => Promise<T>;
export const actingAsPlayer = (db: Db, dailyTokens: number, requireUser: (request: FastifyRequest) => Promise<number>): AsPlayer =>
  async (request, run) => {
    const userId = await requireUser(request);
    return transaction(db, async (tx) => run(tx, await lockPlayer(tx, userId, dailyTokens)));
  };

export async function readInventory(tx: Tx, userId: number): Promise<Quantities> {
  const { rows } = await tx.query<{ item: string; quantity: number }>(
    "SELECT item, quantity FROM inventory_items WHERE user_id = $1 AND quantity > 0 ORDER BY item",
    [userId],
  );
  return Object.fromEntries(rows.map((r) => [r.item, r.quantity]));
}

export async function readBelt(tx: Tx, player: Player): Promise<(string | null)[]> {
  const { rows } = await tx.query<{ position: number; item: string }>("SELECT position, item FROM belt_slots WHERE user_id = $1", [player.user_id]);
  return Array.from({ length: player.belt_size }, (_, i) => rows.find((r) => r.position === i)?.item ?? null);
}

export const MAX_POCKETS = 4;
/** Coud une poche de plus à la ceinture. Faux si elle les a déjà toutes. */
export const addPocket = async (tx: Tx, userId: number): Promise<boolean> =>
  Boolean((await tx.query("UPDATE players SET belt_size = belt_size + 1 WHERE user_id = $1 AND belt_size < $2", [userId, MAX_POCKETS])).rowCount);

/** Certaines actions changeraient le lieu ou l'école au milieu d'une partie. */
export async function requireNoPlay(tx: Tx, player: Player): Promise<void> {
  const { rowCount } = await tx.query("SELECT 1 FROM plays WHERE user_id = $1 AND status = 'active'", [player.user_id]);
  if (rowCount) throw new HttpError(409, "Terminez d'abord votre partie en cours.");
}
/** Change de lieu. La conversation en cours s'arrête là. */
export async function goTo(tx: Tx, player: Player, place: string): Promise<void> {
  await tx.query("DELETE FROM conversations WHERE user_id = $1", [player.user_id]);
  await tx.query("UPDATE players SET place_id = $2 WHERE user_id = $1", [player.user_id, place]);
  await tx.query("INSERT INTO visited_places (user_id, place_id) VALUES ($1, $2), ($1, $3) ON CONFLICT DO NOTHING", [player.user_id, player.place_id, place]);
  const { rows: [{ visited }] } = await tx.query<{ visited: number }>("SELECT count(*)::int AS visited FROM visited_places WHERE user_id = $1", [player.user_id]);
  await reach(tx, player.user_id, "zone", visited);
}
/** Relit le joueur après un changement, dans la même transaction. */
export const reread = async (tx: Tx, player: Player): Promise<Player> => (await tx.query<Player>("SELECT * FROM players WHERE user_id = $1", [player.user_id])).rows[0];

export const addQuantities = (a: Quantities, b: Quantities): Quantities => {
  const sum = { ...a };
  for (const [item, n] of Object.entries(b)) sum[item] = (sum[item] ?? 0) + n;
  return sum;
};
