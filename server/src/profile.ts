/** What players see of themselves and of others: their own state, their public page, and all their data on request. */
import { categoryName, gradeName, placeName, schoolName, titleName } from "@naturalchimie/common/names.ts";
import { say } from "@naturalchimie/common/text.ts";
import type { School } from "@naturalchimie/common/schools.ts";
import type { Me, Profile, WithNotices } from "@naturalchimie/common/contract.ts";
import { belongingImage, belongings, readBelongings } from "./belongings.ts";
import { classOf } from "./classes.ts";
import type { ServerConfig } from "./config.ts";
import { isCupPlay } from "./cup.ts";
import type { Db } from "./db.ts";
import { HttpError } from "./errors.ts";
import { avatarOf, wornFace } from "./face.ts";
import { CTHULHU, readFacts } from "./facts.ts";
import type { AsPlayer } from "./asPlayer.ts";
import { readTitles } from "./counters.ts";
import { maxEnergy } from "./energy.ts";
import { claimGifts } from "./giftDelivery.ts";
import { reread } from "./player.ts";
import { isDone, nextSteps, settleQuest } from "./quests.ts";
import { object, text, type App } from "./routes.ts";
import { countUnread } from "./messages.ts";
import { isModerator } from "./moderation.ts";
import { closedReason, findPlace } from "./places.ts";
import { elementsWon, schoolGift, xpNeeded } from "./progress.ts";
import { rankList, readRanks } from "./ranks.ts";
import { recipeById } from "./recipes.ts";
import { readReputations, reputationList } from "./schools.ts";
import { activePlay, nextPlay, publicPlay } from "./plays.ts";

export function registerProfiles(app: App, db: Db, config: ServerConfig, asPlayer: AsPlayer) {
  app.get("/api/me", (request) =>
    asPlayer<WithNotices<Me>>(request, async (tx, before) => {
      const userId = before.user_id;
      const gifts = await claimGifts(tx, before);
      const { active, notices } = await settleQuest(tx, before);
      const player = await reread(tx, before);
      const facts = await readFacts(tx, player);
      const energyMax = await maxEnergy(tx, userId);
      const schoolRecipe = (player.grade_choice && (await schoolGift(tx, player, player.grade + 1))?.name) ?? null;
      const next = nextPlay(player, active);
      const choice = player.grade_choice?.map((id) => recipeById.get(id)!);
      const { rows } = await tx.query<{ username: string; face: number[] }>(`SELECT username, ${wornFace("players")} AS face FROM users JOIN players ON user_id = id WHERE id = $1`, [userId]);
      const play = await activePlay(tx, userId);
      return {
        username: rows[0].username,
        unread: await countUnread(tx, userId),
        moderator: await isModerator(tx, userId),
        /** null if this server has no admin mode. */
        admin: config.adminMode ? player.admin : null,
        avatar: avatarOf({ ...player, face: rows[0].face }),
        faceChosen: player.face_chosen,
        haunted: facts.belongings.has(CTHULHU),
        tokens: player.tokens,
        dailyTokens: config.dailyTokens,
        gold: player.gold,
        xp: player.xp,
        xpNeeded: xpNeeded(player.grade),
        grade: player.grade,
        gradeName: gradeName(player.grade),
        gradeUp: choice
          ? {
              name: gradeName(player.grade + 1),
              elements: elementsWon(player.grade + 1),
              more: elementsWon(player.grade + 1) - elementsWon(player.grade),
              recipes: choice.map(({ id, name, category, description }) => ({ id, name, category, categoryName: categoryName(category), description })),
              schoolRecipe,
            }
          : null,
        school: player.school === "gu" ? null : schoolName(player.school),
        schoolClass: await classOf(tx, userId),
        place: placeName(player.place_id),
        playBlocked: closedReason(findPlace(player.place_id), facts),
        isCup: isCupPlay(player, next.quest !== null),
        /** Step of the followed quest that is played here. */
        questGoal: next.quest && { title: next.quest.title, goal: next.quest.goal },
        quest: active && { name: active.story.name, ready: isDone(active), steps: nextSteps(active) },
        notices: [...gifts, ...notices],
        energy: player.energy,
        maxEnergy: energyMax,
        activePlay: play ? publicPlay(play) : null,
      };
    }),
  );

  app.get("/api/me/export", { config: { rateLimit: { max: 10, timeWindow: "10 minutes" } } }, async (request, reply) => {
    return asPlayer(request, async (tx, player) => {
      reply.header("content-disposition", 'attachment; filename="naturalchimie-donnees.json"');
      const one = async (sql: string) => (await tx.query(sql, [player.user_id])).rows;
      return {
        account: (await one("SELECT username, email, role, created_at FROM users WHERE id = $1"))[0],
        player: (await one("SELECT place_id, school, schools_left, energy, grade, xp, gold, tokens, belt_size, face, title FROM players WHERE user_id = $1"))[0],
        inventory: await one("SELECT item, quantity FROM inventory_items WHERE user_id = $1 AND quantity > 0 ORDER BY item"),
        belt: await one("SELECT position, item FROM belt_slots WHERE user_id = $1 ORDER BY position"),
        recipes: await one("SELECT recipe, known, uses FROM player_recipes WHERE user_id = $1 ORDER BY recipe"),
        ranks: await one("SELECT category, points FROM recipe_ranks WHERE user_id = $1 ORDER BY category"),
        reputations: await one("SELECT school, points FROM reputations WHERE user_id = $1 ORDER BY school"),
        belongings: await one("SELECT item, used_at FROM belongings WHERE user_id = $1 ORDER BY item"),
        quests: await one("SELECT quest, current, progress, accepted_at FROM player_quests WHERE user_id = $1 ORDER BY accepted_at"),
        questsDone: await one("SELECT quest, times, last_day FROM quests_done WHERE user_id = $1 ORDER BY quest"),
        purchases: await one("SELECT merchant, product, day, quantity FROM purchases WHERE user_id = $1 ORDER BY day"),
        schoolClass: (await one("SELECT name, rights, joined_at FROM class_members JOIN classes ON id = class_id WHERE user_id = $1"))[0] ?? null,
        classApplication: (await one("SELECT name, refused, a.created_at FROM class_applications a LEFT JOIN classes c ON c.id = class_id WHERE user_id = $1"))[0] ?? null,
        counters: await one("SELECT counter, value FROM counters WHERE user_id = $1 ORDER BY counter"),
        visitedPlaces: await one("SELECT place_id FROM visited_places WHERE user_id = $1 ORDER BY place_id"),
        photos: await one("SELECT taken_at, won_on::text FROM christmas_photos WHERE user_id = $1 ORDER BY id"),
        effects: await one("SELECT effect, expires_at FROM player_effects WHERE user_id = $1"),
        forum: await one("SELECT kind, name, quantity, expires_at FROM forum_perks WHERE user_id = $1"),
        topicsAndPosts: await one("SELECT title AS topic, body, removed_by, posts.created_at FROM posts JOIN topics ON topics.id = topic_id WHERE user_id = $1 ORDER BY posts.id"),
        messages: await one(
          `SELECT s.username AS sender, r.username AS recipient, subject, body, told, m.created_at FROM messages m LEFT JOIN users s ON s.id = sender_id LEFT JOIN users r ON r.id = recipient_id
           WHERE (sender_id = $1 AND NOT sender_deleted) OR (recipient_id = $1 AND NOT recipient_deleted) ORDER BY m.id`,
        ),
        blocked: await one("SELECT username FROM player_blocks JOIN users ON id = blocked_id WHERE user_id = $1"),
        contacts: await one("SELECT username, added_at FROM contacts JOIN users ON id = contact_id WHERE user_id = $1 ORDER BY username"),
        press: await one("SELECT kind, title, body, days, status, refusal, published_on::text, created_at FROM press WHERE user_id = $1 ORDER BY id"),
        reports: await one("SELECT reason, created_at FROM reports WHERE reporter_id = $1 ORDER BY id"),
        ledger: await one("SELECT item, delta, cause, created_at FROM ledger WHERE user_id = $1 ORDER BY id"),
        sessions: await one("SELECT created_at, expires_at FROM sessions WHERE user_id = $1"),
        plays: await one("SELECT place_id, actions, status, score, level, gains, started_at, ended_at FROM plays WHERE user_id = $1 ORDER BY id"),
      };
    });
  });

  app.get("/api/players/:username", { schema: { params: object({ username: text() }) } }, async (request): Promise<Profile> => {
    const { rows } = await db.query<{ id: number; username: string; grade: number; school: School; face: number[]; title: string | null; dedication: string | null }>(
      `SELECT id, username, grade, school, title, CASE WHEN muted_until > now() THEN NULL ELSE dedication END AS dedication, ${wornFace("players")} AS face FROM users JOIN players ON user_id = id WHERE lower(username) = lower($1)`,
      [request.params.username],
    );
    const user = rows[0];
    if (!user) throw new HttpError(404, say("errors.unknownPlayer"));
    const [ranks, schoolClass, goals, owned] = await Promise.all([
      readRanks(db, user.id),
      classOf(db, user.id),
      readTitles(db, user.id),
      readBelongings(db, user.id),
    ]);
    return {
      username: user.username,
      avatar: avatarOf(user),
      grade: user.grade,
      gradeName: gradeName(user.grade),
      elementsWon: elementsWon(user.grade),
      title: user.title ? { id: user.title, name: titleName(user.title) } : null,
      goals,
      dedication: user.dedication,
      collection: belongings.filter((b) => owned.has(b.id)).map((b) => ({ ...b, image: belongingImage(b.id) })),
      schoolId: user.school,
      school: user.school === "gu" ? null : schoolName(user.school),
      schoolClass,
      reputations: reputationList(await readReputations(db, user.id)),
      ranks: rankList(ranks),
    };
  });
}
