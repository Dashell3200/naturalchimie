/** How requests reach a player: locked in a transaction, with the day's allowance up to date. */
import type { FastifyRequest } from "fastify";
import { parisDay } from "../core/calendar.ts";
import type { ServerConfig } from "../core/config.ts";
import { transaction, type Db, type Tx } from "../core/db.ts";
import { recover } from "../models/player/energy.ts";
import type { Player } from "../models/player/player.ts";
import { change } from "../models/player/wallet.ts";
import { inventoryItems, isQuestObject } from "../models/world/items.ts";

/** Admin mode reserves, refilled on each action. */
const ADMIN_STOCK = { gold: 50_000, tokens: 99, energy: 99, item: 99 };
/** A specific destroyer only exists through the quest or recipe that gives it: keeping it would make the inventory unreadable. */
const ADMIN_ITEMS = inventoryItems.filter((id) => !isQuestObject(id) && !/^Destroyer\(\d/.test(id));
async function replenish(tx: Tx, userId: number): Promise<void> {
  await tx.query(
    `WITH old AS (SELECT gold, tokens FROM players WHERE user_id = $1),
       filled AS (UPDATE players SET gold = greatest(gold, $2), tokens = greatest(tokens, $3), energy = greatest(energy, $4) WHERE user_id = $1 RETURNING gold, tokens)
     INSERT INTO ledger (user_id, item, delta, cause)
       SELECT $1, item, delta, 'admin' FROM old, filled, LATERAL (VALUES ('gold', filled.gold - old.gold), ('tokens', filled.tokens - old.tokens)) AS v(item, delta) WHERE delta > 0`,
    [userId, ADMIN_STOCK.gold, ADMIN_STOCK.tokens, ADMIN_STOCK.energy],
  );
  // Without going through `change`: these free items must not count for titles.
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

/** Tops up the day's pyrams and movement points, without ever removing any, and locks the player. */
export async function lockPlayer(tx: Tx, userId: number, dailyTokens: number, adminMode = false): Promise<Player> {
  const today = parisDay();
  const read = async () => (await tx.query<Player & { stale: boolean }>(
    `SELECT *, tokens_refilled_on < $2 AS stale
     FROM players WHERE user_id = $1 FOR UPDATE`,
    [userId, today],
  )).rows[0];
  const player = await read();
  // The choice stays in the database: it is worth nothing on a server started without this mode.
  const refilled = adminMode && player.admin;
  if (refilled) await replenish(tx, userId);
  if (!player.stale) return refilled ? read() : player;
  await tx.query("UPDATE players SET tokens_refilled_on = $2 WHERE user_id = $1", [userId, today]);
  await change(tx, userId, { tokens: Math.max(0, dailyTokens - (await read()).tokens) }, "daily");
  await recover(tx, userId);
  return read();
}

/** All that is needed from a request to know who sent it. */
export type WithSession = Pick<FastifyRequest, "cookies">;
/** Runs an action in a transaction, with the logged-in player locked. */
export type AsPlayer = <T>(request: WithSession, run: (tx: Tx, player: Player) => Promise<T>) => Promise<T>;
export function actingAsPlayer(db: Db, { dailyTokens, adminMode }: Pick<ServerConfig, "dailyTokens" | "adminMode">, requireUser: (request: WithSession) => Promise<number>): AsPlayer {
  /** Last action of each player. The next one waits here: waiting in the database would hold a connection the others need. */
  const last = new Map<number, Promise<unknown>>();
  return async (request, run) => {
    const userId = await requireUser(request);
    const before = last.get(userId);
    const act = () => transaction(db, async (tx) => run(tx, await lockPlayer(tx, userId, dailyTokens, adminMode)));
    const action = before ? before.then(act, act) : act();
    last.set(userId, action);
    try {
      return await action;
    } finally {
      if (last.get(userId) === action) last.delete(userId);
    }
  };
}
