/** Letters from the game, which cannot write on Eternaltwin itself. */
import type { Text } from "@naturalchimie/common/text.ts";
import type { Mail } from "@naturalchimie/common/contract.ts";
import type { Db, Tx } from "../../core/db.ts";
import { announceMessage, messagesSeen } from "../player/owl.ts";

/** What the game writes, in every language. */
type Told = { subject: Text; body: Text };
export async function sendFromGame(tx: Tx, userId: number, subject: Text, body: Text): Promise<void> {
  await tx.query("INSERT INTO letters (user_id, told) VALUES ($1, $2)", [userId, { subject, body } satisfies Told]);
  await announceMessage(tx, userId);
}

export const countUnread = async (db: Db | Tx, userId: number) =>
  Number((await db.query<{ n: string }>("SELECT count(*) AS n FROM letters WHERE user_id = $1 AND read_at IS NULL", [userId])).rows[0].n);

export type Row = { id: number; told: Told; created_at: Date; read_at: Date | null; archived: boolean };
/** Those written from `since`, before `until`: see readThreads. */
export async function readLetters(tx: Tx, userId: number, archived: boolean, since: string, until: string): Promise<Mail[]> {
  await messagesSeen(tx, userId);
  const { rows } = await tx.query<Row>("SELECT * FROM letters WHERE user_id = $1 AND archived = $2 AND created_at >= $3 AND created_at < $4", [userId, archived, since, until]);
  return rows.map(({ id, told, created_at, read_at }) => ({ id: String(id), title: told.subject, people: null, unread: read_at === null, pinned: false, at: created_at.toISOString() }));
}
