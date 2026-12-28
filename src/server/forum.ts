/** Forums : celui de la Grande place, un par école et un par classe. */
import type { FastifyInstance } from "fastify";
import { FREE_SMILEYS, MAX_POST, MAX_SMILEYS, MAX_TOPIC_TITLE, PIN_SMILEYS, splitSmileys, STAMP } from "../community.ts";
import { classOf } from "./classes.ts";
import type { Tx } from "./db.ts";
import { HttpError } from "./errors.ts";
import { avatarOf, wornFace } from "./face.ts";
import { isModerator, reasonSchema, report, requireModerator, requireVoice } from "./moderation.ts";
import { placeName } from "./places.ts";
import { gradeName } from "./progress.ts";
import { rankName, readReputations, reputationRank, SCHOOLS, type Reputations, type School } from "./schools.ts";
import type { AsPlayer } from "./asPlayer.ts";
import { count, titleName } from "./counters.ts";
import type { Player } from "./player.ts";
import { change } from "./wallet.ts";

const TOPICS_PER_PAGE = 20;
const POSTS_PER_PAGE = 15;
const MAX_POSTS_PER_HOUR = 40;
/** Une école ouvre son forum à ceux qu'elle apprécie à ce point : « A bras ouverts ». */
const FRIEND_RANK = 3;
/** La Boule à papote ouvre les forums de partout. */
const ANYWHERE = "papote";
const PIN = "chxpin";
const owns = async (tx: Tx, player: Player, item: string) => Boolean((await tx.query("SELECT 1 FROM belongings WHERE user_id = $1 AND item = $2", [player.user_id, item])).rowCount);

type Forum = { id: string; name: string; description: string; place: string | null; school?: School };
// Lieux et descriptions de forumgroup.xml et de l'aide du jeu.
const FORUMS: Forum[] = [
  { id: "general", name: "Grande place", description: "Vous vous joignez à la foule pour engager la conversation.", place: "agoraa" },
  ...([["gm", "gmsch"], ["ap", "aphall"], ["sk", "sktupu"], ["jz", "jzboy"]] as [School, string][]).map(([school, place]) => ({
    id: school, school, place, name: `Forum ${SCHOOLS[school]}`, description: `Forum réservé aux membres de l'école ${SCHOOLS[school]}... et aux alchimistes qu'ils apprécient.`,
  })),
  { id: "class", name: "Forum privé", description: "Forum réservé aux membres de votre classe.", place: null },
];
/** Forum que l'on trouve dans un lieu, pour la page du royaume. */
export const forumAt = (place: string) => FORUMS.find((f) => f.place === place)?.id ?? null;

type Visitor = { moderator: boolean; anywhere: boolean; schoolClass: { id: number; name: string } | null; reputations: Reputations };
async function visit(tx: Tx, player: Player): Promise<Visitor> {
  return {
    moderator: await isModerator(tx, player.user_id),
    anywhere: await owns(tx, player, ANYWHERE),
    schoolClass: await classOf(tx, player.user_id),
    reputations: await readReputations(tx, player.user_id),
  };
}

/** Pourquoi le joueur ne peut pas lire ce forum, et pourquoi il ne peut pas y écrire. null : il peut. */
function accessTo(forum: Forum, player: Player, visitor: Visitor): { read: string | null; write: string | null } {
  if (forum.id === "class") {
    const blocked = visitor.schoolClass ? null : "Il faut appartenir à une classe.";
    return { read: blocked, write: blocked };
  }
  if (visitor.moderator) return { read: null, write: null };
  const away = visitor.anywhere || player.place_id === forum.place ? null : `Rendez-vous à ${placeName(forum.place!)}, ou procurez-vous une Boule à papote.`;
  const { school } = forum;
  if (!school || player.school === school) return { read: away, write: away };
  const isFriend = reputationRank(visitor.reputations[school]) >= FRIEND_RANK;
  return {
    read: isFriend ? away : `Réputation « ${rankName(FRIEND_RANK)} » demandée auprès de cette école.`,
    write: `Seuls les élèves de l'école ${SCHOOLS[school]} écrivent ici.`,
  };
}

type Topic = { id: number; forum: string; class_id: number | null; title: string; pinned: boolean; locked: boolean };

async function enter(tx: Tx, player: Player, id: string) {
  const forum = FORUMS.find((f) => f.id === id);
  if (!forum) throw new HttpError(404, "Ce forum n'existe pas.");
  const visitor = await visit(tx, player);
  const access = accessTo(forum, player, visitor);
  if (access.read) throw new HttpError(403, access.read);
  return { forum, visitor, access, classId: forum.id === "class" ? visitor.schoolClass!.id : null };
}
async function findTopic(tx: Tx, player: Player, id: number) {
  const { rows: [topic] } = await tx.query<Topic>("SELECT * FROM topics WHERE id = $1", [id]);
  if (!topic) throw new HttpError(404, "Cette discussion n'existe plus.");
  const place = await enter(tx, player, topic.forum);
  if (topic.class_id !== place.classId) throw new HttpError(404, "Cette discussion n'existe plus.");
  return { topic, ...place };
}
async function findPost(tx: Tx, player: Player, id: number) {
  const { rows: [post] } = await tx.query<{ id: number; topic_id: number; user_id: number | null }>("SELECT id, topic_id, user_id FROM posts WHERE id = $1 AND removed_by IS NULL", [id]);
  if (!post) throw new HttpError(404, "Ce message n'existe plus.");
  return { post, ...(await findTopic(tx, player, post.topic_id)) };
}

/** Vérifie les smileys d'un texte et dépense ceux qui sont comptés. */
export async function spendSmileys(tx: Tx, player: Player, text: string): Promise<void> {
  const smileys = new Map<string, number>();
  const written = splitSmileys(text).filter((_, i) => i % 2);
  if (written.length > MAX_SMILEYS) throw new HttpError(422, "Votre message est apparenté à du flood et n'a donc pas été envoyé. Merci d'utiliser moins d'icônes.");
  for (const name of written) smileys.set(name, (smileys.get(name) ?? 0) + 1);
  for (const [name, quantity] of smileys) {
    if (name in FREE_SMILEYS) continue;
    if (name in PIN_SMILEYS) {
      if (!(await owns(tx, player, PIN))) throw new HttpError(409, "Il faut le Pin's Chouettex édition Collector pour ce smiley.");
      continue;
    }
    if (name === STAMP) {
      const { rows: [stock] } = await tx.query<{ quantity: number }>("SELECT quantity FROM inventory_items WHERE user_id = $1 AND item = 'Stamp'", [player.user_id]);
      if ((stock?.quantity ?? 0) < quantity) throw new HttpError(409, "Impossible d'envoyer le message, vous n'avez pas de Chouette Timbre à coller dessus.");
      await change(tx, player.user_id, { Stamp: -quantity }, "stamp");
      continue;
    }
    const { rowCount } = await tx.query("UPDATE forum_perks SET quantity = quantity - $3 WHERE user_id = $1 AND kind = 'smiley' AND name = $2 AND quantity >= $3", [player.user_id, name, quantity]);
    if (!rowCount) throw new HttpError(409, `Vous n'avez plus assez de smileys « :${name}: ».`);
  }
}

/** Publie une réponse. Les smileys spéciaux se dépensent, et l'encre doit être encore valable. */
async function write(tx: Tx, player: Player, topicId: number, body: string, color: string | null): Promise<void> {
  requireVoice(player);
  const { rows: [{ recent }] } = await tx.query<{ recent: string }>("SELECT count(*) AS recent FROM posts WHERE user_id = $1 AND created_at > now() - interval '1 hour'", [player.user_id]);
  if (Number(recent) >= MAX_POSTS_PER_HOUR) throw new HttpError(429, "Vous avez beaucoup écrit. Réessayez dans une heure.");
  if (color !== null) {
    const { rowCount } = await tx.query("SELECT 1 FROM forum_perks WHERE user_id = $1 AND kind = 'color' AND name = $2 AND expires_at > now()", [player.user_id, color]);
    if (!rowCount) throw new HttpError(409, "Vous n'avez pas cette couleur d'écriture.");
  }
  await spendSmileys(tx, player, body);
  await tx.query("INSERT INTO posts (topic_id, user_id, body, color) VALUES ($1, $2, $3, $4)", [topicId, player.user_id, body.trim(), color]);
  await count(tx, player.user_id, { msg: 1 });
  await tx.query("UPDATE topics SET last_post_at = now() WHERE id = $1", [topicId]);
}

export const readPerks = async (tx: Tx, player: Player) => {
  const { rows } = await tx.query<{ kind: string; name: string; quantity: number }>(
    "SELECT kind, name, quantity FROM forum_perks WHERE user_id = $1 AND (quantity > 0 OR expires_at > now()) ORDER BY name",
    [player.user_id],
  );
  const { rows: [stamps] } = await tx.query<{ quantity: number }>("SELECT quantity FROM inventory_items WHERE user_id = $1 AND item = 'Stamp'", [player.user_id]);
  return {
    pin: await owns(tx, player, PIN),
    stamps: stamps?.quantity ?? 0,
    colors: rows.filter((r) => r.kind === "color").map((r) => r.name),
    smileys: rows.filter((r) => r.kind === "smiley").map(({ name, quantity }) => ({ name, quantity })),
  };
};

/** Une discussion est lue si elle l'a été depuis son dernier message, seule ou avec tout le forum. `user` : numéro du paramètre. */
const READS = (user: number) => `LEFT JOIN topic_reads tr ON tr.topic_id = t.id AND tr.user_id = $${user} LEFT JOIN forum_reads fr ON fr.forum = t.forum AND fr.user_id = $${user}`;
const UNREAD = "last_post_at > coalesce(greatest(tr.read_at, fr.read_at), '-infinity')";

export function registerForum(app: FastifyInstance, asPlayer: AsPlayer) {
  const id = { type: "integer", minimum: 1 } as const;
  const page = { type: "object", properties: { page: { type: "integer", minimum: 1, maximum: 100_000 } } } as const;
  const text = { body: { type: "string", minLength: 1, maxLength: MAX_POST, pattern: "\\S" }, color: { type: ["string", "null"], maxLength: 2 } } as const;

  app.get("/api/forums", (request) =>
    asPlayer(request, async (tx, player) => {
      const visitor = await visit(tx, player);
      const { rows } = await tx.query<{ forum: string; topics: string; unread: string; last: Date }>(
        `SELECT t.forum, count(*) AS topics, count(*) FILTER (WHERE ${UNREAD}) AS unread, max(last_post_at) AS last FROM topics t ${READS(2)}
         WHERE class_id IS NULL OR class_id = $1 GROUP BY t.forum`,
        [visitor.schoolClass?.id ?? null, player.user_id],
      );
      return FORUMS.filter((f) => f.id !== "class" || visitor.schoolClass).map((f) => {
        const about = rows.find((r) => r.forum === f.id);
        return { id: f.id, name: f.id === "class" ? `${f.name} : ${visitor.schoolClass!.name}` : f.name, description: f.description, blocked: accessTo(f, player, visitor).read, topics: Number(about?.topics ?? 0), unread: Number(about?.unread ?? 0), lastAt: about?.last ?? null };
      });
    }),
  );

  app.get<{ Params: { forum: string }; Querystring: { page?: number } }>("/api/forums/:forum", { schema: { querystring: page } }, (request) =>
    asPlayer(request, async (tx, player) => {
      const { forum, access, classId } = await enter(tx, player, request.params.forum);
      const at = request.query.page ?? 1;
      const { rows } = await tx.query<Topic & { author: string | null; posts: string; last_post_at: Date; last_author: string | null; unread: boolean; total: string }>(
        `SELECT t.*, ${UNREAD} AS unread, author.username AS author, stats.posts, last.username AS last_author, count(*) OVER () AS total FROM topics t
         CROSS JOIN LATERAL (SELECT count(*) AS posts, min(id) AS first, max(id) AS last FROM posts WHERE topic_id = t.id) AS stats
         LEFT JOIN posts fp ON fp.id = stats.first LEFT JOIN users author ON author.id = fp.user_id
         LEFT JOIN posts lp ON lp.id = stats.last LEFT JOIN users last ON last.id = lp.user_id ${READS(5)}
         WHERE t.forum = $1 AND class_id IS NOT DISTINCT FROM $2 ORDER BY pinned DESC, last_post_at DESC, t.id DESC LIMIT $3 OFFSET $4`,
        [forum.id, classId, TOPICS_PER_PAGE, (at - 1) * TOPICS_PER_PAGE, player.user_id],
      );
      return {
        id: forum.id, name: forum.name, description: forum.description, writeBlocked: access.write, perks: await readPerks(tx, player),
        page: at, pages: Math.max(1, Math.ceil(Number(rows[0]?.total ?? 0) / TOPICS_PER_PAGE)),
        topics: rows.map((t) => ({ id: t.id, title: t.title, pinned: t.pinned, locked: t.locked, unread: t.unread, author: t.author, answers: Number(t.posts) - 1, lastAuthor: t.last_author, lastAt: t.last_post_at })),
      };
    }),
  );

  app.post<{ Params: { forum: string }; Body: { title: string; body: string; color?: string | null } }>(
    "/api/forums/:forum",
    { schema: { body: { type: "object", required: ["title", "body"], additionalProperties: false, properties: { title: { type: "string", minLength: 1, maxLength: MAX_TOPIC_TITLE, pattern: "\\S" }, ...text } } } },
    async (request, reply) => {
      const topic = await asPlayer(request, async (tx, player) => {
        const { forum, access, classId } = await enter(tx, player, request.params.forum);
        if (access.write) throw new HttpError(403, access.write);
        const { rows } = await tx.query<{ id: number }>("INSERT INTO topics (forum, class_id, title) VALUES ($1, $2, $3) RETURNING id", [forum.id, classId, request.body.title.trim()]);
        await write(tx, player, rows[0].id, request.body.body, request.body.color ?? null);
        return rows[0];
      });
      return reply.code(201).send(topic);
    },
  );

  app.post<{ Params: { forum: string } }>("/api/forums/:forum/read", async (request, reply) => {
    await asPlayer(request, async (tx, player) => {
      const { forum } = await enter(tx, player, request.params.forum);
      await tx.query("INSERT INTO forum_reads (user_id, forum) VALUES ($1, $2) ON CONFLICT (user_id, forum) DO UPDATE SET read_at = now()", [player.user_id, forum.id]);
    });
    return reply.code(204).send();
  });

  app.get("/api/perks", (request) => asPlayer(request, readPerks));

  /** Sans page demandée, on arrive aux messages les plus récents. */
  app.get<{ Params: { id: number }; Querystring: { page?: number } }>("/api/topics/:id", { schema: { params: { type: "object", properties: { id } }, querystring: page } }, (request) =>
    asPlayer(request, async (tx, player) => {
      const { topic, forum, access, visitor } = await findTopic(tx, player, request.params.id);
      const { rows: [{ total }] } = await tx.query<{ total: string }>("SELECT count(*) AS total FROM posts WHERE topic_id = $1", [topic.id]);
      const pages = Math.max(1, Math.ceil(Number(total) / POSTS_PER_PAGE));
      const at = Math.min(request.query.page ?? pages, pages);
      const { rows } = await tx.query<{ id: number; body: string; color: string | null; created_at: Date; removed_by: string | null; user_id: number | null; username: string; face: number[]; school: School; grade: number; title: string | null; moderator: boolean }>(
        `SELECT posts.id, body, color, posts.created_at, removed_by, posts.user_id, username, ${wornFace("p")} AS face, school, grade, title, moderator
         FROM posts LEFT JOIN users u ON u.id = posts.user_id LEFT JOIN players p ON p.user_id = posts.user_id WHERE topic_id = $1 ORDER BY posts.id LIMIT $2 OFFSET $3`,
        [topic.id, POSTS_PER_PAGE, (at - 1) * POSTS_PER_PAGE],
      );
      await tx.query("INSERT INTO topic_reads (user_id, topic_id) VALUES ($1, $2) ON CONFLICT (user_id, topic_id) DO UPDATE SET read_at = now()", [player.user_id, topic.id]);
      return {
        id: topic.id, title: topic.title, pinned: topic.pinned, locked: topic.locked, forum: { id: forum.id, name: forum.name }, page: at, pages,
        moderator: visitor.moderator, writeBlocked: access.write ?? (topic.locked && !visitor.moderator ? "Cette discussion est fermée." : null), perks: await readPerks(tx, player),
        posts: rows.map((r) => ({
          id: r.id, body: r.removed_by ? null : r.body, removedBy: r.removed_by, color: r.color, at: r.created_at, mine: r.user_id === player.user_id,
          author: r.user_id === null ? null : { username: r.username, avatar: avatarOf(r), title: titleName(r.title) ?? gradeName(r.grade), school: r.school, moderator: r.moderator },
        })),
      };
    }),
  );

  app.post<{ Params: { id: number }; Body: { body: string; color?: string | null } }>(
    "/api/topics/:id",
    { schema: { params: { type: "object", properties: { id } }, body: { type: "object", required: ["body"], additionalProperties: false, properties: text } } },
    async (request, reply) => {
      await asPlayer(request, async (tx, player) => {
        const { topic, access, visitor } = await findTopic(tx, player, request.params.id);
        if (access.write) throw new HttpError(403, access.write);
        if (topic.locked && !visitor.moderator) throw new HttpError(409, "Cette discussion est fermée.");
        await write(tx, player, topic.id, request.body.body, request.body.color ?? null);
      });
      return reply.code(204).send();
    },
  );

  app.post<{ Params: { id: number }; Body: { pinned: boolean; locked: boolean } }>(
    "/api/topics/:id/state",
    { schema: { params: { type: "object", properties: { id } }, body: { type: "object", required: ["pinned", "locked"], additionalProperties: false, properties: { pinned: { type: "boolean" }, locked: { type: "boolean" } } } } },
    async (request, reply) => {
      await asPlayer(request, async (tx, player) => {
        await requireModerator(tx, player);
        const { topic } = await findTopic(tx, player, request.params.id);
        await tx.query("UPDATE topics SET pinned = $2, locked = $3 WHERE id = $1", [topic.id, request.body.pinned, request.body.locked]);
      });
      return reply.code(204).send();
    },
  );

  /** Chacun efface ses messages, un modérateur efface aussi ceux des autres. */
  app.delete<{ Params: { id: number } }>("/api/posts/:id", { schema: { params: { type: "object", properties: { id } } } }, async (request, reply) => {
    await asPlayer(request, async (tx, player) => {
      // Un modérateur peut agir sur un signalement venu du forum privé d'une classe.
      if (await isModerator(tx, player.user_id)) {
        await tx.query("UPDATE posts SET removed_by = CASE WHEN user_id = $2 THEN 'author' ELSE 'moderator' END WHERE id = $1 AND removed_by IS NULL", [request.params.id, player.user_id]);
        return;
      }
      const { post } = await findPost(tx, player, request.params.id);
      if (post.user_id !== player.user_id) throw new HttpError(403, "Ce message n'est pas le vôtre.");
      await tx.query("UPDATE posts SET removed_by = 'author' WHERE id = $1", [post.id]);
    });
    return reply.code(204).send();
  });

  app.post<{ Params: { id: number }; Body: { reason: string } }>(
    "/api/posts/:id/report",
    { schema: { params: { type: "object", properties: { id } }, body: { type: "object", required: ["reason"], additionalProperties: false, properties: { reason: reasonSchema } } } },
    async (request, reply) => {
      await asPlayer(request, async (tx, player) => {
        const { post } = await findPost(tx, player, request.params.id);
        if (post.user_id === player.user_id) throw new HttpError(409, "Ce message est le vôtre : vous pouvez l'effacer.");
        await report(tx, player, { post: post.id }, request.body.reason);
      });
      return reply.code(204).send();
    },
  );
}
