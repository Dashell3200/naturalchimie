/** Messages privés entre joueurs, et messages du jeu. */
import type { FastifyInstance } from "fastify";
import { MAX_MESSAGE, MAX_SUBJECT } from "../community.ts";
import type { Db, Tx } from "./db.ts";
import { HttpError } from "./errors.ts";
import { avatarOf, wornFace } from "./face.ts";
import { spendSmileys } from "./forum.ts";
import { findUser, reasonSchema, report, requireVoice } from "./moderation.ts";
import { announceMessage, messagesSeen } from "./owl.ts";
import { gradeName } from "./progress.ts";
import type { School } from "./schools.ts";
import type { AsPlayer } from "./asPlayer.ts";
import type { Player } from "./player.ts";

const PER_PAGE = 20;
/** Assez pour discuter, trop peu pour inonder tout le royaume. */
const MAX_PER_HOUR = 30;
/** Le même texte, envoyé deux fois dans ce délai, passe pour du courrier indésirable. */
const SPAM_MINUTES = 10;
const MAX_CONTACTS = 200;

export async function sendFromGame(tx: Tx, userId: number, subject: string, body: string): Promise<void> {
  await tx.query("INSERT INTO messages (from_game, recipient_id, subject, body) VALUES (true, $1, $2, $3)", [userId, subject, body]);
  await announceMessage(tx, userId);
}

export const countUnread = async (db: Db | Tx, userId: number) =>
  Number((await db.query<{ n: string }>("SELECT count(*) AS n FROM messages WHERE recipient_id = $1 AND NOT recipient_deleted AND read_at IS NULL", [userId])).rows[0].n);

type Row = { id: number; mine: boolean; from_game: boolean; other: string | null; subject: string; body: string; created_at: Date; read_at: Date | null; archived: boolean };
const describe = (m: Row) => ({ archived: m.archived && !m.mine, id: m.id, sent: m.mine, fromGame: m.from_game, other: m.other, subject: m.subject, at: m.created_at, read: m.read_at !== null });

async function findMessage(tx: Tx, player: Player, id: number): Promise<Row> {
  const { rows } = await tx.query<Row>(
    `SELECT m.*, sender_id IS NOT DISTINCT FROM $2 AS mine, username AS other FROM messages m
     LEFT JOIN users ON users.id = CASE WHEN sender_id = $2 THEN recipient_id ELSE sender_id END
     WHERE m.id = $1 AND ((sender_id = $2 AND NOT sender_deleted) OR (recipient_id = $2 AND NOT recipient_deleted))`,
    [id, player.user_id],
  );
  if (!rows[0]) throw new HttpError(404, "Ce message n'existe plus.");
  return rows[0];
}

export function registerMessages(app: FastifyInstance, asPlayer: AsPlayer) {
  const params = { type: "object", properties: { id: { type: "integer", minimum: 1 } } } as const;

  app.get<{ Querystring: { box: "inbox" | "archive" | "sent"; page: number } }>(
    "/api/messages",
    { schema: { querystring: { type: "object", properties: { box: { enum: ["inbox", "archive", "sent"], default: "inbox" }, page: { type: "integer", minimum: 1, maximum: 10_000, default: 1 } } } } },
    (request) =>
      asPlayer(request, async (tx, player) => {
        const { box, page } = request.query;
        const [own, other, deleted] = box === "sent" ? ["sender_id", "recipient_id", "sender_deleted"] : ["recipient_id", "sender_id", "recipient_deleted"];
        if (box === "inbox") await messagesSeen(tx, player.user_id);
        const { rows } = await tx.query<Row & { total: string }>(
          `SELECT m.*, $4::boolean AS mine, username AS other, count(*) OVER () AS total FROM messages m LEFT JOIN users ON users.id = ${other}
           WHERE ${own} = $1 AND NOT ${deleted} ${box === "sent" ? "" : `AND archived = ${box === "archive"}`} ORDER BY m.id DESC LIMIT $2 OFFSET $3`,
          [player.user_id, PER_PAGE, (page - 1) * PER_PAGE, box === "sent"],
        );
        const blocked = await tx.query<{ username: string }>("SELECT username FROM player_blocks JOIN users ON id = blocked_id WHERE user_id = $1 ORDER BY username", [player.user_id]);
        return { messages: rows.map(describe), page, pages: Math.max(1, Math.ceil(Number(rows[0]?.total ?? 0) / PER_PAGE)), blocked: blocked.rows.map((r) => r.username) };
      }),
  );

  app.get<{ Params: { id: number } }>("/api/messages/:id", { schema: { params } }, (request) =>
    asPlayer(request, async (tx, player) => {
      const message = await findMessage(tx, player, request.params.id);
      await messagesSeen(tx, player.user_id);
      if (!message.mine) await tx.query("UPDATE messages SET read_at = coalesce(read_at, now()) WHERE id = $1", [message.id]);
      return { ...describe(message), body: message.body };
    }),
  );

  app.post<{ Body: { to: string; subject: string; body: string } }>(
    "/api/messages",
    {
      schema: {
        body: {
          type: "object", required: ["to", "subject", "body"], additionalProperties: false,
          properties: {
            to: { type: "string", maxLength: 20 },
            subject: { type: "string", minLength: 1, maxLength: MAX_SUBJECT, pattern: "\\S" },
            body: { type: "string", minLength: 1, maxLength: MAX_MESSAGE, pattern: "\\S" },
          },
        },
      },
    },
    async (request, reply) => {
      await asPlayer(request, async (tx, player) => {
        requireVoice(player);
        const to = await findUser(tx, request.body.to);
        if (to.id === player.user_id) throw new HttpError(409, "Vous ne pouvez pas vous écrire à vous-même.");
        const { rows: [limits] } = await tx.query<{ blocked: boolean; recent: string; repeated: boolean }>(
          `SELECT EXISTS (SELECT 1 FROM player_blocks WHERE user_id = $2 AND blocked_id = $1) AS blocked,
             (SELECT count(*) FROM messages WHERE sender_id = $1 AND created_at > now() - interval '1 hour') AS recent,
             EXISTS (SELECT 1 FROM messages WHERE sender_id = $1 AND body = $3 AND created_at > now() - make_interval(mins => $4)) AS repeated`,
          [player.user_id, to.id, request.body.body.trim(), SPAM_MINUTES],
        );
        if (limits.blocked) throw new HttpError(403, "Ce joueur ne souhaite pas recevoir vos messages.");
        if (Number(limits.recent) >= MAX_PER_HOUR) throw new HttpError(429, "Vous avez envoyé beaucoup de messages. Réessayez dans une heure.");
        if (limits.repeated) throw new HttpError(409, "Votre message n'a pas été envoyé. L'envoi de plusieurs messages similaires dans un court laps de temps n'est pas autorisé.");
        await spendSmileys(tx, player, request.body.body);
        await tx.query("INSERT INTO messages (sender_id, recipient_id, subject, body) VALUES ($1, $2, $3, $4)", [player.user_id, to.id, request.body.subject.trim(), request.body.body.trim()]);
        await announceMessage(tx, to.id);
      });
      return reply.code(204).send();
    },
  );

  app.delete<{ Params: { id: number } }>("/api/messages/:id", { schema: { params } }, async (request, reply) => {
    await asPlayer(request, async (tx, player) => {
      const message = await findMessage(tx, player, request.params.id);
      await tx.query(`UPDATE messages SET ${message.mine ? "sender_deleted" : "recipient_deleted"} = true WHERE id = $1`, [message.id]);
      // Un message que plus personne ne voit s'efface, sauf si un modérateur doit encore le lire.
      await tx.query(
        `DELETE FROM messages m WHERE id = $1 AND (sender_deleted OR sender_id IS NULL) AND (recipient_deleted OR recipient_id IS NULL)
           AND NOT EXISTS (SELECT 1 FROM reports WHERE message_id = m.id AND closed_at IS NULL)`,
        [message.id],
      );
    });
    return reply.code(204).send();
  });

  app.post<{ Params: { id: number }; Body: { archived: boolean } }>(
    "/api/messages/:id/archive",
    { schema: { params, body: { type: "object", required: ["archived"], additionalProperties: false, properties: { archived: { type: "boolean" } } } } },
    async (request, reply) => {
      await asPlayer(request, async (tx, player) => {
        const message = await findMessage(tx, player, request.params.id);
        if (message.mine) throw new HttpError(409, "Seul un message reçu s'archive.");
        await tx.query("UPDATE messages SET archived = $2 WHERE id = $1", [message.id, request.body.archived]);
      });
      return reply.code(204).send();
    },
  );

  /** Range ou marque comme lue toute la boîte de réception. */
  app.post<{ Body: { do: "read" | "archive" } }>(
    "/api/messages/all",
    { schema: { body: { type: "object", required: ["do"], additionalProperties: false, properties: { do: { enum: ["read", "archive"] } } } } },
    async (request, reply) => {
      await asPlayer(request, async (tx, player) => {
        await messagesSeen(tx, player.user_id);
        await tx.query(
          `UPDATE messages SET read_at = coalesce(read_at, now()), archived = $2 WHERE recipient_id = $1 AND NOT recipient_deleted AND NOT archived`,
          [player.user_id, request.body.do === "archive"],
        );
      });
      return reply.code(204).send();
    },
  );

  app.get("/api/contacts", (request) =>
    asPlayer(request, async (tx, player) => {
      const { rows } = await tx.query<{ username: string; face: number[]; school: School; grade: number }>(
        `SELECT username, ${wornFace("p")} AS face, school, grade FROM contacts JOIN users ON id = contact_id JOIN players p ON p.user_id = contact_id
         WHERE contacts.user_id = $1 ORDER BY lower(username)`,
        [player.user_id],
      );
      return rows.map((c) => ({ username: c.username, avatar: avatarOf(c), school: c.school, gradeName: gradeName(c.grade) }));
    }),
  );

  app.post<{ Body: { username: string; contact: boolean } }>(
    "/api/contacts",
    { schema: { body: { type: "object", required: ["username", "contact"], additionalProperties: false, properties: { username: { type: "string", maxLength: 20 }, contact: { type: "boolean" } } } } },
    async (request, reply) => {
      await asPlayer(request, async (tx, player) => {
        const other = await findUser(tx, request.body.username);
        if (other.id === player.user_id) throw new HttpError(409, "Vous êtes déjà votre meilleur contact.");
        if (!request.body.contact) return void (await tx.query("DELETE FROM contacts WHERE user_id = $1 AND contact_id = $2", [player.user_id, other.id]));
        const { rows: [{ n }] } = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM contacts WHERE user_id = $1", [player.user_id]);
        if (n >= MAX_CONTACTS) throw new HttpError(409, "Votre liste de contacts est pleine.");
        await tx.query("DELETE FROM player_blocks WHERE user_id = $1 AND blocked_id = $2", [player.user_id, other.id]);
        await tx.query("INSERT INTO contacts (user_id, contact_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [player.user_id, other.id]);
      });
      return reply.code(204).send();
    },
  );

  app.post<{ Params: { id: number }; Body: { reason: string } }>(
    "/api/messages/:id/report",
    { schema: { params, body: { type: "object", required: ["reason"], additionalProperties: false, properties: { reason: reasonSchema } } } },
    async (request, reply) => {
      await asPlayer(request, async (tx, player) => {
        const message = await findMessage(tx, player, request.params.id);
        if (message.mine || message.from_game) throw new HttpError(409, "Seul un message reçu d'un joueur se signale.");
        await report(tx, player, { message: message.id }, request.body.reason);
      });
      return reply.code(204).send();
    },
  );

  app.post<{ Body: { username: string; blocked: boolean } }>(
    "/api/blocks",
    { schema: { body: { type: "object", required: ["username", "blocked"], additionalProperties: false, properties: { username: { type: "string", maxLength: 20 }, blocked: { type: "boolean" } } } } },
    async (request, reply) => {
      await asPlayer(request, async (tx, player) => {
        const other = await findUser(tx, request.body.username);
        if (other.id === player.user_id) throw new HttpError(409, "Vous ne pouvez pas vous bloquer vous-même.");
        if (request.body.blocked) await tx.query("DELETE FROM contacts WHERE user_id = $1 AND contact_id = $2", [player.user_id, other.id]);
        await tx.query(
          request.body.blocked ? "INSERT INTO player_blocks (user_id, blocked_id) VALUES ($1, $2) ON CONFLICT DO NOTHING" : "DELETE FROM player_blocks WHERE user_id = $1 AND blocked_id = $2",
          [player.user_id, other.id],
        );
      });
      return reply.code(204).send();
    },
  );
}
