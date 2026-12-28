import { say } from "@naturalchimie/common/text.ts";
import { MAX_MUTE_DAYS } from "@naturalchimie/common/limits.ts";
import type { ModerationQueue } from "@naturalchimie/common/contract.ts";
import { MAX_REASON } from "@naturalchimie/common/community.ts";
import { DAY_MS } from "../core/calendar.ts";
import { HttpError } from "../core/errors.ts";
import type { AsPlayer } from "./asPlayer.ts";
import { findUser } from "../models/player/player.ts";
import { byId, integer, object, USERNAME, writing, type App } from "../core/routes.ts";
import { isModerator, requireModerator } from "../models/community/moderation.ts";
import type { Dated } from "../models/community/moderation.ts";

export const REASON = writing(MAX_REASON);

export function registerModeration(app: App, asPlayer: AsPlayer) {
  app.get("/api/moderation", (request) =>
    asPlayer<ModerationQueue>(request, async (tx, player) => {
      await requireModerator(tx, player);
      const reports = await tx.query<Dated<"reports">>(
        `SELECT r.id, r.reason, r.created_at AS "at", reporter.username AS reporter, author.username AS author, p.body,
           p.id AS "postId", p.topic_id AS "topicId", t.title AS topic, p.removed_by IS NOT NULL AS removed
         FROM reports r JOIN users reporter ON reporter.id = r.reporter_id
         JOIN posts p ON p.id = r.post_id JOIN topics t ON t.id = p.topic_id LEFT JOIN users author ON author.id = p.user_id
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
      await tx.query(
        `UPDATE reports SET closed_at = now() FROM reports chosen
         WHERE chosen.id = $1 AND reports.post_id = chosen.post_id AND reports.closed_at IS NULL`,
        [request.params.id],
      );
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
        if (await isModerator(tx, target.id)) throw new HttpError(409, say("errors.muteModerator"));
        await tx.query("UPDATE players SET muted_until = $2 WHERE user_id = $1", [target.id, days ? new Date(Date.now() + days * DAY_MS) : null]);
      });
    },
  );
}
