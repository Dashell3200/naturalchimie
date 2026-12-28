/** Letters from the game, which cannot write on Eternaltwin itself. */
import { say, type Text } from "@naturalchimie/common/text.ts";
import type { Letter, Mail } from "@naturalchimie/common/contract.ts";
import type { Db, Tx } from "./db.ts";
import { HttpError } from "./errors.ts";
import { announceMessage, messagesSeen } from "./owl.ts";
import { byId, flag, object, type App } from "./routes.ts";
import type { AsPlayer } from "./asPlayer.ts";

/** What the game writes, in every language. */
type Told = { subject: Text; body: Text };
export async function sendFromGame(tx: Tx, userId: number, subject: Text, body: Text): Promise<void> {
  await tx.query("INSERT INTO letters (user_id, told) VALUES ($1, $2)", [userId, { subject, body } satisfies Told]);
  await announceMessage(tx, userId);
}

export const countUnread = async (db: Db | Tx, userId: number) =>
  Number((await db.query<{ n: string }>("SELECT count(*) AS n FROM letters WHERE user_id = $1 AND read_at IS NULL", [userId])).rows[0].n);

type Row = { id: number; told: Told; created_at: Date; read_at: Date | null; archived: boolean };
/** Those written from `since`, before `until`: see readThreads. */
export async function readLetters(tx: Tx, userId: number, archived: boolean, since: string, until: string): Promise<Mail[]> {
  await messagesSeen(tx, userId);
  const { rows } = await tx.query<Row>("SELECT * FROM letters WHERE user_id = $1 AND archived = $2 AND created_at >= $3 AND created_at < $4", [userId, archived, since, until]);
  return rows.map(({ id, told, created_at, read_at }) => ({ id: String(id), title: told.subject, people: null, unread: read_at === null, pinned: false, at: created_at.toISOString() }));
}

export function registerLetters(app: App, asPlayer: AsPlayer) {
  app.get("/api/letters/:id", { schema: { params: byId } }, (request) =>
    asPlayer<Letter>(request, async (tx, player) => {
      const { rows: [letter] } = await tx.query<Row>("UPDATE letters SET read_at = coalesce(read_at, now()) WHERE user_id = $1 AND id = $2 RETURNING *", [player.user_id, request.params.id]);
      if (!letter) throw new HttpError(404, say("errors.goneMessage"));
      await messagesSeen(tx, player.user_id);
      return { ...letter.told, at: letter.created_at.toISOString(), archived: letter.archived };
    }),
  );

  app.post("/api/letters/:id/archive", { schema: { params: byId, body: object({ archived: flag }) } }, async (request) => {
    await asPlayer(request, async (tx, player) => {
      const { rowCount } = await tx.query("UPDATE letters SET archived = $3 WHERE user_id = $1 AND id = $2", [player.user_id, request.params.id, request.body.archived]);
      if (!rowCount) throw new HttpError(404, say("errors.goneMessage"));
    });
  });

  app.delete("/api/letters/:id", { schema: { params: byId } }, async (request) => {
    await asPlayer(request, async (tx, player) => {
      const { rowCount } = await tx.query("DELETE FROM letters WHERE user_id = $1 AND id = $2", [player.user_id, request.params.id]);
      if (!rowCount) throw new HttpError(404, say("errors.goneMessage"));
    });
  });
}
