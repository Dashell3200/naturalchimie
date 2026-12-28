/** Things a player has or does not have: collections, teleporters, and the invisible marks left by dialogs. */
import { belongingName } from "@naturalchimie/common/names.ts";
import { say, type Text } from "@naturalchimie/common/text.ts";
import type { Db, Tx } from "../../core/db.ts";
import { readData } from "../world/items.ts";

type Belonging = { id: string; name: Text; description: Text };
/** Items kept forever: collection and teleporters. The other possessions are invisible marks. */
export const belongings = [...readData<{ id: string }[]>("collections"), ...readData<{ id: string }[]>("teleporters")].map(({ id }): Belonging => ({ id, name: belongingName(id), description: say(`belongings.${id}`) }));
export const belongingInfo = new Map(belongings.map((b) => [b.id, b]));
export const belongingImage = (id: string) => `/shop/${id}.png`;

export const readBelongings = async (db: Db | Tx, userId: number): Promise<Set<string>> =>
  new Set((await db.query<{ item: string }>("SELECT item FROM belongings WHERE user_id = $1", [userId])).rows.map((r) => r.item));

export const owns = async (tx: Tx, userId: number, item: string): Promise<boolean> =>
  Boolean((await tx.query("SELECT 1 FROM belongings WHERE user_id = $1 AND item = $2", [userId, item])).rowCount);

/** Gives these things, those already owned aside. True if any is new. */
export async function acquire(tx: Tx, userId: number, ...items: string[]): Promise<boolean> {
  if (items.length === 0) return false;
  return Boolean((await tx.query("INSERT INTO belongings (user_id, item) SELECT $1, unnest($2::text[]) ON CONFLICT DO NOTHING", [userId, items])).rowCount);
}

export async function lose(tx: Tx, userId: number, ...items: string[]): Promise<void> {
  if (items.length) await tx.query("DELETE FROM belongings WHERE user_id = $1 AND item = ANY($2)", [userId, items]);
}
/** Takes this mark from every player at once. */
export const loseEverywhere = (tx: Tx, item: string) => tx.query("DELETE FROM belongings WHERE item = $1", [item]);

/** When each used thing will work again, for those that need rest. */
export async function readyTimes(tx: Tx, userId: number, restHours: number): Promise<Map<string, Date>> {
  const { rows } = await tx.query<{ item: string; ready_at: Date }>(
    "SELECT item, used_at + make_interval(hours => $2) AS ready_at FROM belongings WHERE user_id = $1 AND used_at + make_interval(hours => $2) > now()",
    [userId, restHours],
  );
  return new Map(rows.map((r) => [r.item, r.ready_at]));
}
/** Uses a thing. False if it is still resting, or not owned. */
export const spend = async (tx: Tx, userId: number, item: string, restHours: number): Promise<boolean> =>
  Boolean((await tx.query(
    "UPDATE belongings SET used_at = now() WHERE user_id = $1 AND item = $2 AND (used_at IS NULL OR used_at + make_interval(hours => $3) <= now())",
    [userId, item, restHours],
  )).rowCount);
