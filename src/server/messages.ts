/** Private messages between players, and messages from the game. */
import type { School } from "../schoolNames.ts";
import { pageCount } from "../paging.ts";
import type { Contact, Mail, Mailbox } from "../contract.ts";
import { MAX_MESSAGE, MAX_SUBJECT } from "../community.ts";
import type { Db, Tx } from "./db.ts";
import { HttpError } from "./errors.ts";
import { avatarOf, wornFace } from "./face.ts";
import { spendSmileys } from "./forumPerks.ts";
import { REASON, report, requireVoice } from "./moderation.ts";
import { announceMessage, messagesSeen } from "./owl.ts";
import { findUser } from "./player.ts";
import { gradeName } from "./progress.ts";
import { byId, flag, integer, object, oneOf, USERNAME, withDefault, writing, type App } from "./routes.ts";
import type { AsPlayer } from "./asPlayer.ts";
import type { Player } from "./player.ts";

const PER_PAGE = 20;
/** Enough to chat, too few to flood the whole kingdom. */
const MAX_PER_HOUR = 30;
/** The same text, sent twice within this delay, is treated as junk mail. */
const SPAM_MINUTES = 10;
const MAX_CONTACTS = 200;

export async function sendFromGame(tx: Tx, userId: number, subject: string, body: string): Promise<void> {
  await tx.query("INSERT INTO messages (from_game, recipient_id, subject, body) VALUES (true, $1, $2, $3)", [userId, subject, body]);
  await announceMessage(tx, userId);
}

export const countUnread = async (db: Db | Tx, userId: number) =>
  Number((await db.query<{ n: string }>("SELECT count(*) AS n FROM messages WHERE recipient_id = $1 AND NOT recipient_deleted AND read_at IS NULL", [userId])).rows[0].n);

type Row = { id: number; mine: boolean; from_game: boolean; other: string | null; subject: string; body: string; created_at: Date; read_at: Date | null; archived: boolean };
const describe = (m: Row): Mail => ({ archived: m.archived && !m.mine, id: m.id, sent: m.mine, fromGame: m.from_game, other: m.other, subject: m.subject, at: m.created_at.toISOString(), read: m.read_at !== null });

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

/** Erases the messages that nobody sees any more, unless a moderator still has to read them. */
const eraseUnseen = (tx: Tx, ids: number[]) =>
  tx.query(
    `DELETE FROM messages m WHERE id = ANY($1) AND (sender_deleted OR sender_id IS NULL) AND (recipient_deleted OR recipient_id IS NULL)
       AND NOT EXISTS (SELECT 1 FROM reports WHERE message_id = m.id AND closed_at IS NULL)`,
    [ids],
  );

/** To call before an account goes: the other side keeps its copy. */
export async function leaveMailbox(tx: Tx, userId: number): Promise<void> {
  const { rows } = await tx.query<{ id: number }>(
    `UPDATE messages SET sender_deleted = sender_deleted OR sender_id = $1, recipient_deleted = recipient_deleted OR recipient_id = $1
     WHERE $1 IN (sender_id, recipient_id) RETURNING id`,
    [userId],
  );
  await eraseUnseen(tx, rows.map((r) => r.id));
}

export function registerMessages(app: App, asPlayer: AsPlayer) {
  app.get(
    "/api/messages",
    { schema: { querystring: object({ box: withDefault(oneOf(["inbox", "archive", "sent"]), "inbox"), page: withDefault(integer(1, 10_000), 1) }) } },
    (request) =>
      asPlayer<Mailbox>(request, async (tx, player) => {
        const { box, page } = request.query;
        const [own, other, deleted] = box === "sent" ? ["sender_id", "recipient_id", "sender_deleted"] : ["recipient_id", "sender_id", "recipient_deleted"];
        if (box === "inbox") await messagesSeen(tx, player.user_id);
        const { rows } = await tx.query<Row & { total: string }>(
          `SELECT m.*, $4::boolean AS mine, username AS other, count(*) OVER () AS total FROM messages m LEFT JOIN users ON users.id = ${other}
           WHERE ${own} = $1 AND NOT ${deleted} ${box === "sent" ? "" : `AND archived = ${box === "archive"}`} ORDER BY m.id DESC LIMIT $2 OFFSET $3`,
          [player.user_id, PER_PAGE, (page - 1) * PER_PAGE, box === "sent"],
        );
        const blocked = await tx.query<{ username: string }>("SELECT username FROM player_blocks JOIN users ON id = blocked_id WHERE user_id = $1 ORDER BY username", [player.user_id]);
        return { messages: rows.map(describe), page, pages: pageCount(rows[0]?.total ?? 0, PER_PAGE), blocked: blocked.rows.map((r) => r.username) };
      }),
  );

  app.get("/api/messages/:id", { schema: { params: byId } }, (request) =>
    asPlayer<Mail & { body: string }>(request, async (tx, player) => {
      const message = await findMessage(tx, player, request.params.id);
      await messagesSeen(tx, player.user_id);
      if (!message.mine) await tx.query("UPDATE messages SET read_at = coalesce(read_at, now()) WHERE id = $1", [message.id]);
      return { ...describe(message), body: message.body };
    }),
  );

  app.post(
    "/api/messages",
    { schema: { body: object({ to: USERNAME, subject: writing(MAX_SUBJECT), body: writing(MAX_MESSAGE) }) } },
    async (request) => {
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
    },
  );

  app.delete("/api/messages/:id", { schema: { params: byId } }, async (request) => {
    await asPlayer(request, async (tx, player) => {
      const message = await findMessage(tx, player, request.params.id);
      await tx.query(`UPDATE messages SET ${message.mine ? "sender_deleted" : "recipient_deleted"} = true WHERE id = $1`, [message.id]);
      await eraseUnseen(tx, [message.id]);
    });
  });

  app.post(
    "/api/messages/:id/archive",
    { schema: { params: byId, body: object({ archived: flag }) } },
    async (request) => {
      await asPlayer(request, async (tx, player) => {
        const message = await findMessage(tx, player, request.params.id);
        if (message.mine) throw new HttpError(409, "Seul un message reçu s'archive.");
        await tx.query("UPDATE messages SET archived = $2 WHERE id = $1", [message.id, request.body.archived]);
      });
    },
  );

  /** Files away or marks as read the whole inbox. */
  app.post(
    "/api/messages/all",
    { schema: { body: object({ do: oneOf(["read", "archive"]) }) } },
    async (request) => {
      await asPlayer(request, async (tx, player) => {
        await messagesSeen(tx, player.user_id);
        await tx.query(
          `UPDATE messages SET read_at = coalesce(read_at, now()), archived = $2 WHERE recipient_id = $1 AND NOT recipient_deleted AND NOT archived`,
          [player.user_id, request.body.do === "archive"],
        );
      });
    },
  );

  app.get("/api/contacts", (request) =>
    asPlayer<Contact[]>(request, async (tx, player) => {
      const { rows } = await tx.query<{ username: string; face: number[]; school: School; grade: number }>(
        `SELECT username, ${wornFace("p")} AS face, school, grade FROM contacts JOIN users ON id = contact_id JOIN players p ON p.user_id = contact_id
         WHERE contacts.user_id = $1 ORDER BY lower(username)`,
        [player.user_id],
      );
      return rows.map((c) => ({ username: c.username, avatar: avatarOf(c), school: c.school, gradeName: gradeName(c.grade) }));
    }),
  );

  app.post(
    "/api/contacts",
    { schema: { body: object({ username: USERNAME, contact: flag }) } },
    async (request) => {
      await asPlayer(request, async (tx, player) => {
        const other = await findUser(tx, request.body.username);
        if (other.id === player.user_id) throw new HttpError(409, "Vous êtes déjà votre meilleur contact.");
        if (!request.body.contact) return void (await tx.query("DELETE FROM contacts WHERE user_id = $1 AND contact_id = $2", [player.user_id, other.id]));
        const { rows: [{ n }] } = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM contacts WHERE user_id = $1", [player.user_id]);
        if (n >= MAX_CONTACTS) throw new HttpError(409, "Votre liste de contacts est pleine.");
        await tx.query("DELETE FROM player_blocks WHERE user_id = $1 AND blocked_id = $2", [player.user_id, other.id]);
        await tx.query("INSERT INTO contacts (user_id, contact_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [player.user_id, other.id]);
      });
    },
  );

  app.post(
    "/api/messages/:id/report",
    { schema: { params: byId, body: object({ reason: REASON }) } },
    async (request) => {
      await asPlayer(request, async (tx, player) => {
        const message = await findMessage(tx, player, request.params.id);
        if (message.mine || message.from_game) throw new HttpError(409, "Seul un message reçu d'un joueur se signale.");
        await report(tx, player, { message: message.id }, request.body.reason);
      });
    },
  );

  app.post(
    "/api/blocks",
    { schema: { body: object({ username: USERNAME, blocked: flag }) } },
    async (request) => {
      await asPlayer(request, async (tx, player) => {
        const other = await findUser(tx, request.body.username);
        if (other.id === player.user_id) throw new HttpError(409, "Vous ne pouvez pas vous bloquer vous-même.");
        if (request.body.blocked) await tx.query("DELETE FROM contacts WHERE user_id = $1 AND contact_id = $2", [player.user_id, other.id]);
        await tx.query(
          request.body.blocked ? "INSERT INTO player_blocks (user_id, blocked_id) VALUES ($1, $2) ON CONFLICT DO NOTHING" : "DELETE FROM player_blocks WHERE user_id = $1 AND blocked_id = $2",
          [player.user_id, other.id],
        );
      });
    },
  );
}
