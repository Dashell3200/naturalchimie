/** Sponsorship: a golden owl for the sponsor at each step of their sponsored player. */
import { say } from "@naturalchimie/common/text.ts";
import type { Tx } from "../../core/db.ts";
import { sendGift } from "./gifts.ts";
import { findUser } from "./player.ts";

/** Plays finished by the sponsored player. The archive gives 0, 20 and 100: here the first one requires a real play. */
export const SPONSOR_STEPS = [1, 20, 100];

export async function findSponsor(tx: Tx, username: string): Promise<number> {
  return (await findUser(tx, username, say("errors.unknownSponsor"))).id;
}

/** To be called when a play ends, just before recording it as finished. */
export async function thankSponsor(tx: Tx, userId: number): Promise<void> {
  const { rows: [{ sponsor, played }] } = await tx.query<{ sponsor: number | null; played: number }>(
    "SELECT sponsor_id AS sponsor, (SELECT count(*)::int FROM plays WHERE user_id = $1 AND status = 'finished') AS played FROM players WHERE user_id = $1",
    [userId],
  );
  const games = played + 1;
  if (sponsor && SPONSOR_STEPS.includes(games)) await sendGift(tx, [sponsor], `sponsor:${userId}:${games}`, { items: { GodFather: 1 } });
}
