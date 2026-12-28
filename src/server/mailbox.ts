/** What becomes of private messages once nobody can read them. */
import type { Tx } from "./db.ts";

/** Erases the messages that nobody sees any more, unless a moderator still has to read them. */
export const eraseUnseen = (tx: Tx, ids: number[]) =>
  tx.query(
    `DELETE FROM messages m WHERE id = ANY($1) AND (sender_deleted OR sender_id IS NULL) AND (recipient_deleted OR recipient_id IS NULL)
       AND NOT EXISTS (SELECT 1 FROM reports WHERE message_id = m.id AND closed_at IS NULL)`,
    [ids],
  );

/** To call before an account goes: the other side keeps its copy. */
export async function leaveMailbox(tx: Tx, userId: number): Promise<void> {
  // The player's reports go with the account: they must not keep a message that nobody will read.
  await tx.query("DELETE FROM reports WHERE reporter_id = $1", [userId]);
  const { rows } = await tx.query<{ id: number }>(
    `UPDATE messages SET sender_deleted = sender_deleted OR sender_id = $1, recipient_deleted = recipient_deleted OR recipient_id = $1
     WHERE $1 IN (sender_id, recipient_id) RETURNING id`,
    [userId],
  );
  await eraseUnseen(tx, rows.map((r) => r.id));
}
