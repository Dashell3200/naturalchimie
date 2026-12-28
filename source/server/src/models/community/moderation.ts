/** Moderation: reports, silenced players and the newspaper's queue. */
import { say } from "@naturalchimie/common/text.ts";
import type { ModerationQueue } from "@naturalchimie/common/contract.ts";
import type { Tx } from "../../core/db.ts";
import { HttpError } from "../../core/errors.ts";
import type { Player } from "../player/player.ts";

export const isModerator = async (tx: Pick<Tx, "query">, userId: number) =>
  (await tx.query<{ moderator: boolean }>("SELECT moderator FROM users WHERE id = $1", [userId])).rows[0].moderator;

export async function requireModerator(tx: Tx, player: Player): Promise<void> {
  if (!(await isModerator(tx, player.user_id))) throw new HttpError(403, say("errors.moderatorsOnly"));
}

/** A silenced player cannot write on the game's forums, in the newspaper, or for their class. */
export function requireVoice(player: Player): void {
  if (player.muted_until && player.muted_until > new Date()) {
    throw new HttpError(403, say("errors.muted", { when: { sayMoment: player.muted_until.toISOString() } }));
  }
}

/** Beyond this, one player could hide the others' reports from the moderators. */
const MAX_OPEN_REPORTS = 20;
/** Records a report. The same player reports a text only once. Private messages are reported to Eternaltwin. */
export async function report(tx: Tx, player: Player, post: number, reason: string): Promise<void> {
  const { rows: [{ n }] } = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM reports WHERE reporter_id = $1 AND closed_at IS NULL", [player.user_id]);
  if (n >= MAX_OPEN_REPORTS) throw new HttpError(409, say("errors.tooManyReports", { n: MAX_OPEN_REPORTS }));
  await tx.query("INSERT INTO reports (reporter_id, post_id, reason) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING", [
    player.user_id, post, reason,
  ]);
}

/** A row of the queue, with its date as the database returns it. */
export type Dated<List extends "reports" | "press"> = Omit<ModerationQueue[List][number], "at"> & { at: Date };
