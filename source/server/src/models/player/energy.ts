/** Movement points. */
import { owns } from "./belongings.ts";
import { cupPerks, ENERGY_BONUS } from "../world/cup.ts";
import type { Tx } from "../../core/db.ts";
import type { Player } from "./player.ts";

/** Three movement points per day, as in the archive, one more with the anti-blister socks and one with the Schools' Cup. */
const DAILY_ENERGY = 3;
export async function maxEnergy(tx: Tx, userId: number): Promise<number> {
  const hasSocks = await owns(tx, userId, "morepa");
  const { rows: [player] } = await tx.query<Player>("SELECT school, grade FROM players WHERE user_id = $1", [userId]);
  return DAILY_ENERGY + (hasSocks ? 1 : 0) + ((await cupPerks(tx, player)).has("average") ? ENERGY_BONUS : 0);
}
/** Gives the player back all their movement points, without ever taking any away. */
export const recover = async (tx: Tx, userId: number) =>
  tx.query("UPDATE players SET energy = greatest(energy, $2) WHERE user_id = $1", [userId, await maxEnergy(tx, userId)]);
