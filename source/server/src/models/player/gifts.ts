/** The mailbox of gifts won while away. Delivery is in giftDelivery.ts. */
import type { School } from "@naturalchimie/common/schools.ts";
import type { Tx } from "../../core/db.ts";
import type { Quantities } from "@naturalchimie/common/quantities.ts";

/** `rank` and `title` only announce a new reputation rank or a new title. */
export type Gift = {
  rank?: number;
  /** Title won, like « quest:15 ». */
  title?: string;
  /** To add to the title counters. */
  counts?: Record<string, number>;
  /** Player who threw a snowball. */
  thrower?: string;
  items?: Quantities; reputation?: Partial<Record<School, number>>; recipe?: string; randomRecipe?: { minWeight: number; maxWeight: number };
};

/** The player receives the gift on their next visit: a transaction never touches another one's player. */
export async function sendGift(tx: Tx, userIds: number[], cause: string, gift: Gift) {
  for (const id of userIds) await tx.query("INSERT INTO gifts (user_id, cause, gift) VALUES ($1, $2, $3)", [id, cause, gift]);
}
