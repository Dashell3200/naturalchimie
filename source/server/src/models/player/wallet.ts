/** What a player owns in numbers. Every amount goes through `change`, which also writes it to the ledger. */
import { say } from "@naturalchimie/common/text.ts";
import { itemName } from "@naturalchimie/common/names.ts";
import { count, reach } from "./counters.ts";
import type { Player } from "./player.ts";
import type { Quantities } from "@naturalchimie/common/quantities.ts";
import type { Tx } from "../../core/db.ts";
import { HttpError } from "../../core/errors.ts";
import { itemInfo } from "../world/items.ts";

/** Currencies and experience, stored in `players`, and what to say when they run out. The rest is in `inventory_items`. */
const CURRENCIES = { gold: "errors.fewKubors", tokens: "errors.fewPyrams", xp: "errors.fewXp" };
type Currency = keyof typeof CURRENCIES;
const CHRONIUM = "Elt(28)";
const isCurrency = (item: string): item is Currency => Object.hasOwn(CURRENCIES, item);

/**
 * Adds (or removes, if negative) quantities and writes a log line for each.
 * Fails without changing anything if the player does not have enough: the transaction is rolled back.
 */
export async function change(tx: Tx, userId: number, deltas: Quantities, cause: string): Promise<void> {
  // Fixed order so that two transactions never block each other.
  for (const [item, delta] of Object.entries(deltas).sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (delta === 0) continue;
    if (!Number.isInteger(delta)) throw new Error(`invalid quantity: ${item} ${delta}`);
    if (!isCurrency(item) && !itemInfo(item)?.inventory) throw new Error(`item outside the inventory: ${item}`);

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
    if (!done.rowCount) throw new HttpError(409, isCurrency(item) ? say(CURRENCIES[item]) : say("errors.fewItems", { item: itemName(item) }));
    if (item === CHRONIUM && delta > 0) await count(tx, userId, { echro: delta });
    await tx.query("INSERT INTO ledger (user_id, item, delta, cause) VALUES ($1, $2, $3, $4)", [userId, item, delta, cause]);
  }
}

/** What of these items this cause has never brought the player, by the ledger. */
export async function neverGiven(tx: Tx, userId: number, items: Quantities, cause: string): Promise<Quantities> {
  const { rows } = await tx.query<{ item: string }>("SELECT item FROM ledger WHERE user_id = $1 AND cause = $2 AND delta > 0 AND item = ANY($3)", [userId, cause, Object.keys(items)]);
  return Object.fromEntries(Object.entries(items).filter(([item]) => !rows.some((row) => row.item === item)));
}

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

const MAX_POCKETS = 4;
/** Sews one more pocket onto the belt. False if it already has them all. */
export const addPocket = async (tx: Tx, userId: number): Promise<boolean> =>
  Boolean((await tx.query("UPDATE players SET belt_size = belt_size + 1 WHERE user_id = $1 AND belt_size < $2", [userId, MAX_POCKETS])).rowCount);
