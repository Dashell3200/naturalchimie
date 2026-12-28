/** How requests reach a player: locked in a transaction, with the day's allowance up to date. */
import type { FastifyRequest } from "fastify";
import { parisDay } from "./calendar.ts";
import { transaction, type Db, type Tx } from "./db.ts";
import { recover } from "./energy.ts";
import type { Player } from "./player.ts";
import { change } from "./wallet.ts";
import { inventoryItems, isQuestObject } from "./items.ts";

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
  const today = parisDay();
  const read = async () => (await tx.query<Player & { stale: boolean }>(
    `SELECT *, tokens_refilled_on < $2 AS stale
     FROM players WHERE user_id = $1 FOR UPDATE`,
    [userId, today],
  )).rows[0];
  const player = await read();
  if (player.admin) await replenish(tx, userId);
  if (!player.stale) return player.admin ? read() : player;
  await tx.query("UPDATE players SET tokens_refilled_on = $2 WHERE user_id = $1", [userId, today]);
  await change(tx, userId, { tokens: Math.max(0, dailyTokens - (await read()).tokens) }, "daily");
  await recover(tx, userId);
  return read();
}

/** All that is needed from a request to know who sent it. */
export type WithSession = Pick<FastifyRequest, "cookies">;
/** Exécute une action dans une transaction, avec le joueur connecté et verrouillé. */
export type AsPlayer = <T>(request: WithSession, run: (tx: Tx, player: Player) => Promise<T>) => Promise<T>;
export const actingAsPlayer = (db: Db, dailyTokens: number, requireUser: (request: WithSession) => Promise<number>): AsPlayer =>
  async (request, run) => {
    const userId = await requireUser(request);
    return transaction(db, async (tx) => run(tx, await lockPlayer(tx, userId, dailyTokens)));
  };

