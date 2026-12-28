/** Modération : signalements, joueurs réduits au silence et file d'attente du journal. */
import type { FastifyInstance } from "fastify";
import { MAX_REASON } from "../community.ts";
import type { Tx } from "./db.ts";
import { HttpError } from "./errors.ts";
import type { AsPlayer } from "./asPlayer.ts";
import type { Player } from "./player.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_MUTE_DAYS = 365;

export const isModerator = async (tx: Pick<Tx, "query">, userId: number) =>
  (await tx.query<{ moderator: boolean }>("SELECT moderator FROM users WHERE id = $1", [userId])).rows[0].moderator;

export async function requireModerator(tx: Tx, player: Player): Promise<void> {
  if (!(await isModerator(tx, player.user_id))) throw new HttpError(403, "Cette page est réservée aux modérateurs.");
}

/** Un joueur réduit au silence n'écrit ni sur les forums, ni aux autres joueurs, ni dans le journal. */
export function requireVoice(player: Player): void {
  if (player.muted_until && player.muted_until > new Date()) {
    throw new HttpError(403, `Un modérateur vous a retiré la parole jusqu'au ${player.muted_until.toLocaleString("fr-FR", { timeZone: "Europe/Paris", dateStyle: "long", timeStyle: "short" })}.`);
  }
}

export async function findUser(tx: Tx, username: string): Promise<{ id: number; username: string }> {
  const { rows } = await tx.query<{ id: number; username: string }>("SELECT id, username FROM users WHERE lower(username) = lower($1)", [username]);
  if (!rows[0]) throw new HttpError(404, "Ce joueur n'existe pas.");
  return rows[0];
}

/** Enregistre un signalement. Le même joueur ne signale un texte qu'une fois. */
export async function report(tx: Tx, player: Player, target: { post: number } | { message: number }, reason: string): Promise<void> {
  await tx.query("INSERT INTO reports (reporter_id, post_id, message_id, reason) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING", [
    player.user_id, "post" in target ? target.post : null, "message" in target ? target.message : null, reason,
  ]);
}
export const reasonSchema = { type: "string", minLength: 1, maxLength: MAX_REASON, pattern: "\\S" } as const;

export function registerModeration(app: FastifyInstance, asPlayer: AsPlayer) {
  const id = { params: { type: "object", properties: { id: { type: "integer", minimum: 1 } } } } as const;

  app.get("/api/moderation", (request) =>
    asPlayer(request, async (tx, player) => {
      await requireModerator(tx, player);
      const reports = await tx.query(
        `SELECT r.id, r.reason, r.created_at AS "at", reporter.username AS reporter, author.username AS author, coalesce(p.body, m.body) AS body,
           p.id AS "postId", p.topic_id AS "topicId", t.title AS topic, m.subject, p.removed_by IS NOT NULL AS removed
         FROM reports r JOIN users reporter ON reporter.id = r.reporter_id
         LEFT JOIN posts p ON p.id = r.post_id LEFT JOIN topics t ON t.id = p.topic_id LEFT JOIN messages m ON m.id = r.message_id
         LEFT JOIN users author ON author.id = coalesce(p.user_id, m.sender_id)
         WHERE closed_at IS NULL ORDER BY r.id LIMIT 100`,
      );
      const press = await tx.query(
        `SELECT press.id, kind, rubric, title, body, days, username AS author, classes.name AS "className", submitted_at AS "at"
         FROM press JOIN users ON users.id = user_id LEFT JOIN classes ON classes.id = class_id WHERE status = 'submitted' ORDER BY submitted_at LIMIT 100`,
      );
      const muted = await tx.query(`SELECT username, muted_until AS until FROM players JOIN users ON id = user_id WHERE muted_until > $1 ORDER BY username`, [new Date()]);
      return { reports: reports.rows, press: press.rows, muted: muted.rows };
    }),
  );

  app.post<{ Params: { id: number } }>("/api/moderation/reports/:id/close", { schema: id }, async (request, reply) => {
    await asPlayer(request, async (tx, player) => {
      await requireModerator(tx, player);
      // Fermer un signalement ferme aussi les autres sur le même texte.
      await tx.query(
        `UPDATE reports SET closed_at = now() FROM reports chosen
         WHERE chosen.id = $1 AND (reports.post_id = chosen.post_id OR reports.message_id = chosen.message_id) AND reports.closed_at IS NULL`,
        [request.params.id],
      );
    });
    return reply.code(204).send();
  });

  app.post<{ Body: { username: string; days: number } }>(
    "/api/moderation/mute",
    {
      schema: {
        body: {
          type: "object", required: ["username", "days"], additionalProperties: false,
          // Zéro jour rend la parole.
          properties: { username: { type: "string", maxLength: 20 }, days: { type: "integer", minimum: 0, maximum: MAX_MUTE_DAYS } },
        },
      },
    },
    async (request, reply) => {
      await asPlayer(request, async (tx, player) => {
        await requireModerator(tx, player);
        const { username, days } = request.body;
        const target = await findUser(tx, username);
        if (await isModerator(tx, target.id)) throw new HttpError(409, "On ne retire pas la parole à un modérateur.");
        await tx.query("UPDATE players SET muted_until = $2 WHERE user_id = $1", [target.id, days ? new Date(Date.now() + days * DAY_MS) : null]);
      });
      return reply.code(204).send();
    },
  );
}
