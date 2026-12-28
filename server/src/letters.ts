/** Letters from the game, which cannot write on Eternaltwin itself. */
import { say, type Text } from "@naturalchimie/common/text.ts";
import { pageCount } from "@naturalchimie/common/paging.ts";
import type { Letter, LetterList, LetterWithBody } from "@naturalchimie/common/contract.ts";
import type { Db, Tx } from "./db.ts";
import { HttpError } from "./errors.ts";
import { announceMessage, messagesSeen } from "./owl.ts";
import { byId, object, pageNumber, withDefault, type App } from "./routes.ts";
import type { AsPlayer } from "./asPlayer.ts";

const PER_PAGE = 20;

/** What the game writes, in every language. */
type Told = { subject: Text; body: Text };
export async function sendFromGame(tx: Tx, userId: number, subject: Text, body: Text): Promise<void> {
  await tx.query("INSERT INTO letters (user_id, told) VALUES ($1, $2)", [userId, { subject, body } satisfies Told]);
  await announceMessage(tx, userId);
}

export const countUnread = async (db: Db | Tx, userId: number) =>
  Number((await db.query<{ n: string }>("SELECT count(*) AS n FROM letters WHERE user_id = $1 AND read_at IS NULL", [userId])).rows[0].n);

type Row = { id: number; told: Told; created_at: Date; read_at: Date | null };
const describe = (letter: Row): Letter => ({ id: letter.id, subject: letter.told.subject, at: letter.created_at.toISOString(), read: letter.read_at !== null });

export function registerLetters(app: App, asPlayer: AsPlayer) {
  app.get("/api/letters", { schema: { querystring: object({ page: withDefault(pageNumber, 1) }) } }, (request) =>
    asPlayer<LetterList>(request, async (tx, player) => {
      const { page } = request.query;
      await messagesSeen(tx, player.user_id);
      const { rows } = await tx.query<Row & { total: string }>(
        "SELECT *, count(*) OVER () AS total FROM letters WHERE user_id = $1 ORDER BY id DESC LIMIT $2 OFFSET $3",
        [player.user_id, PER_PAGE, (page - 1) * PER_PAGE],
      );
      return { letters: rows.map(describe), page, pages: pageCount(rows[0]?.total ?? 0, PER_PAGE) };
    }),
  );

  app.get("/api/letters/:id", { schema: { params: byId } }, (request) =>
    asPlayer<LetterWithBody>(request, async (tx, player) => {
      const { rows: [letter] } = await tx.query<Row>("UPDATE letters SET read_at = coalesce(read_at, now()) WHERE user_id = $1 AND id = $2 RETURNING *", [player.user_id, request.params.id]);
      if (!letter) throw new HttpError(404, say("errors.goneMessage"));
      await messagesSeen(tx, player.user_id);
      return { ...describe(letter), body: letter.told.body };
    }),
  );

  app.delete("/api/letters/:id", { schema: { params: byId } }, async (request) => {
    await asPlayer(request, async (tx, player) => {
      const { rowCount } = await tx.query("DELETE FROM letters WHERE user_id = $1 AND id = $2", [player.user_id, request.params.id]);
      if (!rowCount) throw new HttpError(404, say("errors.goneMessage"));
    });
  });
}
