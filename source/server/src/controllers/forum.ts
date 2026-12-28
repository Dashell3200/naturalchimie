import { gradeName, titleName } from "@naturalchimie/common/names.ts";
import { say } from "@naturalchimie/common/text.ts";
import type { School } from "@naturalchimie/common/schools.ts";
import { pageCount } from "@naturalchimie/common/paging.ts";
import type { Created, ForumList, ForumTopics, TopicView } from "@naturalchimie/common/contract.ts";
import { MAX_POST, MAX_TOPIC_TITLE } from "@naturalchimie/common/community.ts";
import { HttpError } from "../core/errors.ts";
import { avatarOf, wornFace } from "../models/player/face.ts";
import { readPerks } from "../models/community/forumPerks.ts";
import { isModerator, report, requireModerator } from "../models/community/moderation.ts";
import { REASON } from "./moderation.ts";
import { byId, flag, object, optional, orNull, pageNumber, text, writing, type App } from "../core/routes.ts";
import type { AsPlayer } from "./asPlayer.ts";
import { TOPICS_PER_PAGE, POSTS_PER_PAGE, FORUMS, visit, accessTo, enter, findTopic, findPost, write, READS, UNREAD } from "../models/community/forum.ts";
import type { Topic } from "../models/community/forum.ts";

export function registerForum(app: App, asPlayer: AsPlayer) {
  const byForum = object({ forum: text() });
  const page = object({ page: optional(pageNumber) });
  const post = { body: writing(MAX_POST), color: optional(orNull(text(2))) };

  app.get("/api/forums", (request) =>
    asPlayer<ForumList>(request, async (tx, player) => {
      const visitor = await visit(tx, player);
      const { rows } = await tx.query<{ forum: string; topics: string; unread: string; last: Date }>(
        `SELECT t.forum, count(*) AS topics, count(*) FILTER (WHERE ${UNREAD}) AS unread, max(last_post_at) AS last FROM topics t ${READS(2)}
         WHERE class_id IS NULL OR class_id = $1 GROUP BY t.forum`,
        [visitor.schoolClass?.id ?? null, player.user_id],
      );
      return FORUMS.filter((f) => f.id !== "class" || visitor.schoolClass).map((f) => {
        const about = rows.find((r) => r.forum === f.id);
        return { id: f.id, name: f.id === "class" ? say("events.forum.class.named", { name: visitor.schoolClass!.name }) : f.name, description: f.description, blocked: accessTo(f, player, visitor).read, topics: Number(about?.topics ?? 0), unread: Number(about?.unread ?? 0), lastAt: about?.last.toISOString() ?? null };
      });
    }),
  );

  app.get("/api/forums/:forum", { schema: { params: byForum, querystring: page } }, (request) =>
    asPlayer<ForumTopics>(request, async (tx, player) => {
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
        page: at, pages: pageCount(rows[0]?.total ?? 0, TOPICS_PER_PAGE),
        topics: rows.map((t) => ({ id: t.id, title: t.title, pinned: t.pinned, locked: t.locked, unread: t.unread, author: t.author, answers: Number(t.posts) - 1, lastAuthor: t.last_author, lastAt: t.last_post_at.toISOString() })),
      };
    }),
  );

  app.post(
    "/api/forums/:forum",
    { schema: { params: byForum, body: object({ title: writing(MAX_TOPIC_TITLE), ...post }) } },
    async (request, reply) => {
      const topic = await asPlayer<Created>(request, async (tx, player) => {
        const { forum, access, classId } = await enter(tx, player, request.params.forum);
        if (access.write) throw new HttpError(403, access.write);
        const { rows } = await tx.query<{ id: number }>("INSERT INTO topics (forum, class_id, title) VALUES ($1, $2, $3) RETURNING id", [forum.id, classId, request.body.title.trim()]);
        await write(tx, player, rows[0].id, request.body.body, request.body.color ?? null);
        return rows[0];
      });
      return reply.code(201).send(topic);
    },
  );

  app.post("/api/forums/:forum/read", { schema: { params: byForum } }, async (request) => {
    await asPlayer(request, async (tx, player) => {
      const { forum } = await enter(tx, player, request.params.forum);
      await tx.query("INSERT INTO forum_reads (user_id, forum) VALUES ($1, $2) ON CONFLICT (user_id, forum) DO UPDATE SET read_at = now()", [player.user_id, forum.id]);
    });
  });


  /** Without a requested page, one lands on the most recent messages. */
  app.get("/api/topics/:id", { schema: { params: byId, querystring: page } }, (request) =>
    asPlayer<TopicView>(request, async (tx, player) => {
      const { topic, forum, access, visitor } = await findTopic(tx, player, request.params.id);
      const { rows: [{ total }] } = await tx.query<{ total: string }>("SELECT count(*) AS total FROM posts WHERE topic_id = $1", [topic.id]);
      const pages = pageCount(total, POSTS_PER_PAGE);
      const at = Math.min(request.query.page ?? pages, pages);
      const { rows } = await tx.query<{ id: number; body: string; color: string | null; created_at: Date; removed_by: "author" | "moderator" | null; user_id: number | null; username: string; face: number[]; school: School; grade: number; title: string | null; moderator: boolean }>(
        `SELECT posts.id, body, color, posts.created_at, removed_by, posts.user_id, username, ${wornFace("p")} AS face, school, grade, title, moderator
         FROM posts LEFT JOIN users u ON u.id = posts.user_id LEFT JOIN players p ON p.user_id = posts.user_id WHERE topic_id = $1 ORDER BY posts.id LIMIT $2 OFFSET $3`,
        [topic.id, POSTS_PER_PAGE, (at - 1) * POSTS_PER_PAGE],
      );
      await tx.query("INSERT INTO topic_reads (user_id, topic_id) VALUES ($1, $2) ON CONFLICT (user_id, topic_id) DO UPDATE SET read_at = now()", [player.user_id, topic.id]);
      return {
        id: topic.id, title: topic.title, pinned: topic.pinned, locked: topic.locked, forum: { id: forum.id, name: forum.name }, page: at, pages,
        moderator: visitor.moderator, writeBlocked: access.write ?? (topic.locked && !visitor.moderator ? say("errors.topicClosed") : null), perks: await readPerks(tx, player),
        posts: rows.map((r) => ({
          id: r.id, body: r.removed_by ? null : r.body, removedBy: r.removed_by, color: r.color, at: r.created_at.toISOString(), mine: r.user_id === player.user_id,
          author: r.user_id === null ? null : { username: r.username, avatar: avatarOf(r), title: r.title ? titleName(r.title) : gradeName(r.grade), school: r.school, moderator: r.moderator },
        })),
      };
    }),
  );

  app.post(
    "/api/topics/:id",
    { schema: { params: byId, body: object(post) } },
    async (request) => {
      await asPlayer(request, async (tx, player) => {
        const { topic, access, visitor } = await findTopic(tx, player, request.params.id);
        if (access.write) throw new HttpError(403, access.write);
        if (topic.locked && !visitor.moderator) throw new HttpError(409, say("errors.topicClosed"));
        await write(tx, player, topic.id, request.body.body, request.body.color ?? null);
      });
    },
  );

  app.post(
    "/api/topics/:id/state",
    { schema: { params: byId, body: object({ pinned: flag, locked: flag }) } },
    async (request) => {
      await asPlayer(request, async (tx, player) => {
        await requireModerator(tx, player);
        const { topic } = await findTopic(tx, player, request.params.id);
        await tx.query("UPDATE topics SET pinned = $2, locked = $3 WHERE id = $1", [topic.id, request.body.pinned, request.body.locked]);
      });
    },
  );

  /** Everyone deletes their own messages, a moderator also deletes other people's. */
  app.delete("/api/posts/:id", { schema: { params: byId } }, async (request) => {
    await asPlayer(request, async (tx, player) => {
      // A moderator can act on a report coming from a class's private forum.
      if (await isModerator(tx, player.user_id)) {
        await tx.query("UPDATE posts SET removed_by = CASE WHEN user_id = $2 THEN 'author' ELSE 'moderator' END WHERE id = $1 AND removed_by IS NULL", [request.params.id, player.user_id]);
        return;
      }
      const { post } = await findPost(tx, player, request.params.id);
      if (post.user_id !== player.user_id) throw new HttpError(403, say("errors.notYourMessage"));
      await tx.query("UPDATE posts SET removed_by = 'author' WHERE id = $1", [post.id]);
    });
  });

  app.post(
    "/api/posts/:id/report",
    { schema: { params: byId, body: object({ reason: REASON }) } },
    async (request) => {
      await asPlayer(request, async (tx, player) => {
        const { post } = await findPost(tx, player, request.params.id);
        if (post.user_id === player.user_id) throw new HttpError(409, say("errors.yourMessage"));
        await report(tx, player, post.id, request.body.reason);
      });
    },
  );
}
