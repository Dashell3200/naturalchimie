/** Points de déplacement. */
import { cupPerks } from "./cup.ts";
import type { Tx } from "./db.ts";
import type { Player } from "./player.ts";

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

