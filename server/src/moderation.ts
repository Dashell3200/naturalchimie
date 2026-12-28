/** Moderation: reports, silenced players and the newspaper's queue. */
import { MAX_MUTE_DAYS } from "@naturalchimie/common/limits.ts";
import type { ModerationQueue } from "@naturalchimie/common/contract.ts";
import { MAX_REASON } from "@naturalchimie/common/community.ts";
import type { Tx } from "./db.ts";
import { DAY_MS, formatMoment } from "./calendar.ts";
import { HttpError } from "./errors.ts";
import type { AsPlayer } from "./asPlayer.ts";
import { eraseUnseen } from "./mailbox.ts";
import type { Player } from "./player.ts";
import { findUser } from "./player.ts";
import { byId, integer, object, USERNAME, writing, type App } from "./routes.ts";

export const isModerator = async (tx: Pick<Tx, "query">, userId: number) =>
  (await tx.query<{ moderator: boolean }>("SELECT moderator FROM users WHERE id = $1", [userId])).rows[0].moderator;

export async function requireModerator(tx: Tx, player: Player): Promise<void> {
  if (!(await isModerator(tx, player.user_id))) throw new HttpError(403, "Cette page est réservée aux modérateurs.");
}

/** A silenced player cannot write on the forums, to other players, in the newspaper, or for their class. */
export function requireVoice(player: Player): void {
  if (player.muted_until && player.muted_until > new Date()) {
    throw new HttpError(403, `Un modérateur vous a retiré la parole jusqu'au ${formatMoment(player.muted_until)}.`);
  }
}

/** Beyond this, one player could hide the others' reports from the moderators. */
const MAX_OPEN_REPORTS = 20;
/** Records a report. The same player reports a text only once. */
export async function report(tx: Tx, player: Player, target: { post: number } | { message: number }, reason: string): Promise<void> {
  const { rows: [{ n }] } = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM reports WHERE reporter_id = $1 AND closed_at IS NULL", [player.user_id]);
  if (n >= MAX_OPEN_REPORTS) throw new HttpError(409, `Les modérateurs ont déjà ${MAX_OPEN_REPORTS} de vos signalements à lire. Attendez leur réponse.`);
  await tx.query("INSERT INTO reports (reporter_id, post_id, message_id, reason) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING", [
    player.user_id, "post" in target ? target.post : null, "message" in target ? target.message : null, reason,
  ]);
}
export const REASON = writing(MAX_REASON);

/** A row of the queue, with its date as the database returns it. */
type Dated<List extends "reports" | "press"> = Omit<ModerationQueue[List][number], "at"> & { at: Date };

export function registerModeration(app: App, asPlayer: AsPlayer) {
  app.get("/api/moderation", (request) =>
    asPlayer<ModerationQueue>(request, async (tx, player) => {
      await requireModerator(tx, player);
      const reports = await tx.query<Dated<"reports">>(
        `SELECT r.id, r.reason, r.created_at AS "at", reporter.username AS reporter, author.username AS author, coalesce(p.body, m.body) AS body,
           p.id AS "postId", p.topic_id AS "topicId", t.title AS topic, m.subject, p.removed_by IS NOT NULL AS removed
         FROM reports r JOIN users reporter ON reporter.id = r.reporter_id
         LEFT JOIN posts p ON p.id = r.post_id LEFT JOIN topics t ON t.id = p.topic_id LEFT JOIN messages m ON m.id = r.message_id
         LEFT JOIN users author ON author.id = coalesce(p.user_id, m.sender_id)
         WHERE closed_at IS NULL ORDER BY r.id LIMIT 100`,
      );
      const press = await tx.query<Dated<"press">>(
        `SELECT press.id, kind, rubric, title, body, days, username AS author, classes.name AS "className", submitted_at AS "at"
         FROM press JOIN users ON users.id = user_id LEFT JOIN classes ON classes.id = class_id WHERE status = 'submitted' ORDER BY submitted_at LIMIT 100`,
      );
      const muted = await tx.query<{ username: string; until: Date }>(`SELECT username, muted_until AS until FROM players JOIN users ON id = user_id WHERE muted_until > $1 ORDER BY username`, [new Date()]);
      return {
        reports: reports.rows.map((r) => ({ ...r, at: r.at.toISOString() })),
        press: press.rows.map((p) => ({ ...p, at: p.at.toISOString() })),
        muted: muted.rows.map((m) => ({ ...m, until: m.until.toISOString() })),
      };
    }),
  );

  app.post("/api/moderation/reports/:id/close", { schema: { params: byId } }, async (request) => {
    await asPlayer(request, async (tx, player) => {
      await requireModerator(tx, player);
      // Closing a report also closes the others on the same text.
      const { rows } = await tx.query<{ message_id: number | null }>(
        `UPDATE reports SET closed_at = now() FROM reports chosen
         WHERE chosen.id = $1 AND (reports.post_id = chosen.post_id OR reports.message_id = chosen.message_id) AND reports.closed_at IS NULL
         RETURNING reports.message_id`,
        [request.params.id],
      );
      await eraseUnseen(tx, rows.flatMap((r) => r.message_id ?? []));
    });
  });

  app.post(
    "/api/moderation/mute",
    // Zero days gives speech back.
    { schema: { body: object({ username: USERNAME, days: integer(0, MAX_MUTE_DAYS) }) } },
    async (request) => {
      await asPlayer(request, async (tx, player) => {
        await requireModerator(tx, player);
        const { username, days } = request.body;
        const target = await findUser(tx, username);
        if (await isModerator(tx, target.id)) throw new HttpError(409, "On ne retire pas la parole à un modérateur.");
        await tx.query("UPDATE players SET muted_until = $2 WHERE user_id = $1", [target.id, days ? new Date(Date.now() + days * DAY_MS) : null]);
      });
    },
  );
}
