/** What a player may add to forum posts: smileys to spend, ink colors that dry up, and postage stamps. */
import { say } from "@naturalchimie/common/text.ts";
import type { Perks } from "@naturalchimie/common/contract.ts";
import { FREE_SMILEYS, MAX_SMILEYS, PIN_SMILEYS, splitSmileys, STAMP } from "@naturalchimie/common/community.ts";
import { owns } from "../player/belongings.ts";
import type { Tx } from "../../core/db.ts";
import { HttpError } from "../../core/errors.ts";
import type { Player } from "../player/player.ts";
import { change, readInventory } from "../player/wallet.ts";

const PIN = "chxpin";
/** Inventory item spent by the stamp smiley. */
const STAMP_ITEM = "Stamp";

export async function giveSmileys(tx: Tx, userId: number, name: string, quantity: number): Promise<void> {
  await tx.query(
    `INSERT INTO forum_perks (user_id, kind, name, quantity) VALUES ($1, 'smiley', $2, $3)
     ON CONFLICT (user_id, kind, name) DO UPDATE SET quantity = forum_perks.quantity + excluded.quantity`,
    [userId, name, quantity],
  );
}

export async function giveColor(tx: Tx, userId: number, name: string, days: number): Promise<void> {
  await tx.query(
    `INSERT INTO forum_perks (user_id, kind, name, expires_at) VALUES ($1, 'color', $2, now() + make_interval(days => $3))
     ON CONFLICT (user_id, kind, name) DO UPDATE SET expires_at = excluded.expires_at`,
    [userId, name, days],
  );
}

export async function requireColor(tx: Tx, userId: number, color: string): Promise<void> {
  const { rowCount } = await tx.query("SELECT 1 FROM forum_perks WHERE user_id = $1 AND kind = 'color' AND name = $2 AND expires_at > now()", [userId, color]);
  if (!rowCount) throw new HttpError(409, say("errors.noInk"));
}

/** Spends the special smileys of a text, or refuses those the player does not have. */
export async function spendSmileys(tx: Tx, player: Player, text: string): Promise<void> {
  const smileys = new Map<string, number>();
  const written = splitSmileys(text).filter((_, i) => i % 2);
  if (written.length > MAX_SMILEYS) throw new HttpError(422, say("errors.flood"));
  for (const name of written) smileys.set(name, (smileys.get(name) ?? 0) + 1);
  for (const [name, quantity] of smileys) {
    if (FREE_SMILEYS.some((free) => free === name)) continue;
    if (PIN_SMILEYS.some((pin) => pin === name)) {
      if (!(await owns(tx, player.user_id, PIN))) throw new HttpError(409, say("errors.needsPin"));
      continue;
    }
    if (name === STAMP) {
      if (((await readInventory(tx, player.user_id))[STAMP_ITEM] ?? 0) < quantity) throw new HttpError(409, say("errors.needsStamp"));
      await change(tx, player.user_id, { [STAMP_ITEM]: -quantity }, "stamp");
      continue;
    }
    const { rowCount } = await tx.query("UPDATE forum_perks SET quantity = quantity - $3 WHERE user_id = $1 AND kind = 'smiley' AND name = $2 AND quantity >= $3", [player.user_id, name, quantity]);
    if (!rowCount) throw new HttpError(409, say("errors.fewSmileys", { name }));
  }
}

export const readPerks = async (tx: Tx, player: Player): Promise<Perks> => {
  const { rows } = await tx.query<{ kind: string; name: string; quantity: number }>(
    "SELECT kind, name, quantity FROM forum_perks WHERE user_id = $1 AND (quantity > 0 OR expires_at > now()) ORDER BY name",
    [player.user_id],
  );
  return {
    pin: await owns(tx, player.user_id, PIN),
    stamps: (await readInventory(tx, player.user_id))[STAMP_ITEM] ?? 0,
    colors: rows.filter((r) => r.kind === "color").map((r) => r.name),
    smileys: rows.filter((r) => r.kind === "smiley").map(({ name, quantity }) => ({ name, quantity })),
  };
};
