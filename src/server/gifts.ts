/** The mailbox of gifts won while away. Delivery is in giftDelivery.ts. */
import type { School } from "../schoolNames.ts";
import type { Tx } from "./db.ts";
import type { Quantities } from "../quantities.ts";

/** `rank` et `title` annoncent seulement un nouveau rang de réputation ou un nouveau titre. */
export type Gift = {
  rank?: number;
  /** Titre gagné, comme « quest:15 ». */
  title?: string;
  /** À ajouter aux compteurs des titres. */
  counts?: Record<string, number>;
  /** Joueur qui a lancé une boule de neige. */
  thrower?: string;
  items?: Quantities; reputation?: Partial<Record<School, number>>; recipe?: string; randomRecipe?: { minWeight: number; maxWeight: number };
};

/** Le joueur reçoit le cadeau à sa prochaine visite : une transaction ne touche jamais au joueur d'une autre. */
export async function sendGift(tx: Tx, userIds: number[], cause: string, gift: Gift) {
  for (const id of userIds) await tx.query("INSERT INTO gifts (user_id, cause, gift) VALUES ($1, $2, $3)", [id, cause, gift]);
}

