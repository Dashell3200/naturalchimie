/** Letters from the game, which cannot write on Eternaltwin itself. The ones players sent each other before threads are still read here. */
import { say, type Text } from "@naturalchimie/common/text.ts";
import { pageCount } from "@naturalchimie/common/paging.ts";
import type { Letter, LetterList, LetterWithBody } from "@naturalchimie/common/contract.ts";
import type { Db, Tx } from "./db.ts";
import { HttpError } from "./errors.ts";
import { eraseUnseen } from "./mailbox.ts";
import { announceMessage, messagesSeen } from "./owl.ts";
import { byId, object, pageNumber, withDefault, type App } from "./routes.ts";
import type { AsPlayer } from "./asPlayer.ts";
import type { Player } from "./player.ts";

const PER_PAGE = 20;

/** What the game writes, in every language. The letters it sent before that have a subject and a body in French. */
type Told = { subject: Text; body: Text };
export async function sendFromGame(tx: Tx, userId: number, subject: Text, body: Text): Promise<void> {
  await tx.query("INSERT INTO messages (from_game, recipient_id, told) VALUES (true, $1, $2)", [userId, { subject, body } satisfies Told]);
  await announceMessage(tx, userId);
}

const RECEIVED = "recipient_id = $1 AND NOT recipient_deleted";
export const countUnread = async (db: Db | Tx, userId: number) =>
  Number((await db.query<{ n: string }>(`SELECT count(*) AS n FROM messages WHERE ${RECEIVED} AND read_at IS NULL`, [userId])).rows[0].n);

type Row = { id: number; from_game: boolean; sender: string | null; subject: string; body: string; told: Told | null; created_at: Date; read_at: Date | null };
const describe = (m: Row): Letter => ({ id: m.id, fromGame: m.from_game, sender: m.sender, subject: m.told?.subject ?? m.subject, at: m.created_at.toISOString(), read: m.read_at !== null });

async function findLetter(tx: Tx, player: Player, id: number): Promise<Row> {
  const { rows } = await tx.query<Row>(`SELECT m.*, username AS sender FROM messages m LEFT JOIN users ON users.id = sender_id WHERE ${RECEIVED} AND m.id = $2`, [player.user_id, id]);
  if (!rows[0]) throw new HttpError(404, say("errors.goneMessage"));
  return rows[0];
}

export function registerLetters(app: App, asPlayer: AsPlayer) {
  app.get("/api/letters", { schema: { querystring: object({ page: withDefault(pageNumber, 1) }) } }, (request) =>
    asPlayer<LetterList>(request, async (tx, player) => {
      const { page } = request.query;
      await messagesSeen(tx, player.user_id);
      const { rows } = await tx.query<Row & { total: string }>(
        `SELECT m.*, username AS sender, count(*) OVER () AS total FROM messages m LEFT JOIN users ON users.id = sender_id WHERE ${RECEIVED} ORDER BY m.id DESC LIMIT $2 OFFSET $3`,
        [player.user_id, PER_PAGE, (page - 1) * PER_PAGE],
      );
      return { letters: rows.map(describe), page, pages: pageCount(rows[0]?.total ?? 0, PER_PAGE) };
    }),
  );

  app.get("/api/letters/:id", { schema: { params: byId } }, (request) =>
    asPlayer<LetterWithBody>(request, async (tx, player) => {
      const letter = await findLetter(tx, player, request.params.id);
      await messagesSeen(tx, player.user_id);
      await tx.query("UPDATE messages SET read_at = coalesce(read_at, now()) WHERE id = $1", [letter.id]);
      return { ...describe(letter), body: letter.told?.body ?? letter.body };
    }),
  );

  app.delete("/api/letters/:id", { schema: { params: byId } }, async (request) => {
    await asPlayer(request, async (tx, player) => {
      const { id } = await findLetter(tx, player, request.params.id);
      await tx.query("UPDATE messages SET recipient_deleted = true WHERE id = $1", [id]);
      await eraseUnseen(tx, [id]);
    });
  });
}
