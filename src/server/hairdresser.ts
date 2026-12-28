/** Chez Surtouffe : trois coupes standard et quatre à la mode. */
import { acquire, owns } from "./belongings.ts";
import type { Tx } from "./db.ts";
import { count } from "./counters.ts";
import type { Player } from "./player.ts";
import { change } from "./wallet.ts";

const HAIR = 7;
const PRICE = 1500;
const SPECIAL_PRICE = 5000;
/** Les dialogues numérotent les coupes de 0 à 6, comme les dessins. Les quatre dernières sont à la mode. */
const FIRST_SPECIAL = 3;
/** Souvenir laissé par la première visite : le tarif d'accueil ne sert qu'une fois. */
const CLIENT = "hairpr";

export async function cutHair(tx: Tx, player: Player, style: number): Promise<void> {
  const isClient = await owns(tx, player.user_id, CLIENT);
  await change(tx, player.user_id, { gold: -(style >= FIRST_SPECIAL && isClient ? SPECIAL_PRICE : PRICE) }, `hair:${style}`);
  await tx.query("UPDATE players SET face[$2] = $3 WHERE user_id = $1", [player.user_id, HAIR + 1, style]);
  await acquire(tx, player.user_id, CLIENT);
  await count(tx, player.user_id, { hair: 1 });
}
