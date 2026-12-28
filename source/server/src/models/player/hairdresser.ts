/** At Surtouffe: three standard haircuts and four trendy ones. */
import { acquire, owns } from "./belongings.ts";
import type { Tx } from "../../core/db.ts";
import { count } from "./counters.ts";
import { changeFacePart, type Player } from "./player.ts";
import { change } from "./wallet.ts";

const HAIR = 7;
const PRICE = 1500;
const SPECIAL_PRICE = 5000;
/** The dialogues number the haircuts from 0 to 6, like the drawings. The last four are trendy. */
const FIRST_SPECIAL = 3;
/** Memento left by the first visit: the welcome price is only used once. */
const CLIENT = "hairpr";

export async function cutHair(tx: Tx, player: Player, style: number): Promise<void> {
  const isClient = await owns(tx, player.user_id, CLIENT);
  await change(tx, player.user_id, { gold: -(style >= FIRST_SPECIAL && isClient ? SPECIAL_PRICE : PRICE) }, `hair:${style}`);
  await changeFacePart(tx, player, HAIR, style);
  await acquire(tx, player.user_id, CLIENT);
  await count(tx, player.user_id, { hair: 1 });
}
