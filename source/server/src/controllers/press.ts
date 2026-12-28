import { refusalName } from "@naturalchimie/common/names.ts";
import { say } from "@naturalchimie/common/text.ts";
import type { Created } from "@naturalchimie/common/contract.ts";
import { AD_PRICES, adPrice, ARTICLE_RUBRICS, MAX_AD, MAX_ARTICLE, MAX_ARTICLE_TITLE, MAX_REASON, MAX_SUBMITTED, REFUSALS } from "@naturalchimie/common/community.ts";
import { log, ownClass } from "../models/classes/classes.ts";
import { HttpError } from "../core/errors.ts";
import { sendFromGame } from "../models/community/letters.ts";
import { isModerator, requireModerator, requireVoice } from "../models/community/moderation.ts";
import type { AsPlayer } from "./asPlayer.ts";
import { byId, either, flag, integer, object, oneOf, optional, text, writing, type App, type ValueOf } from "../core/routes.ts";
import { MAX_DRAFTS, COLUMNS, describe, pay, findOwn } from "../models/community/press.ts";
import type { Press } from "../models/community/press.ts";

export function registerPress(app: App, asPlayer: AsPlayer) {
  const kind = <const K extends string>(value: K) => oneOf([value]);
  const draft = either(
    object({ kind: kind("article"), rubric: integer(0, ARTICLE_RUBRICS - 1), title: writing(MAX_ARTICLE_TITLE), body: writing(MAX_ARTICLE) }),
    object({ kind: kind("ad"), days: oneOf(AD_PRICES.map((p) => p.days)), body: writing(MAX_AD), forClass: optional(flag) }),
  );
  type Draft = ValueOf<typeof draft>;
  const values = (d: Draft) => (d.kind === "article" ? [d.rubric, d.title.trim(), d.body.trim(), null] : [null, "", d.body.trim(), d.days]);

  app.get("/api/press", (request) =>
    asPlayer(request, async (tx, player) => {
      const { rows } = await tx.query<Press>(
        `SELECT ${COLUMNS} FROM press WHERE (user_id = $1 AND class_id IS NULL) OR class_id = (SELECT class_id FROM class_members WHERE user_id = $1) ORDER BY id DESC LIMIT 60`,
        [player.user_id],
      );
      return rows.map(describe);
    }),
  );

  app.post("/api/press", { schema: { body: draft } }, async (request, reply) => {
    const created = await asPlayer<Created>(request, async (tx, player) => {
      const d = request.body;
      const classId = d.kind === "ad" && d.forClass ? (await ownClass(tx, player, "scribe")).id : null;
      const { rows: [{ n }] } = await tx.query<{ n: string }>("SELECT count(*) AS n FROM press WHERE user_id = $1 AND status IN ('draft', 'refused')", [player.user_id]);
      if (Number(n) >= MAX_DRAFTS) throw new HttpError(409, say("errors.tooManyDrafts"));
      const { rows } = await tx.query<{ id: number }>("INSERT INTO press (user_id, class_id, kind, rubric, title, body, days) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id", [player.user_id, classId, d.kind, ...values(d)]);
      return rows[0];
    });
    return reply.code(201).send(created);
  });

  app.post("/api/press/:id", { schema: { params: byId, body: draft } }, async (request) => {
    await asPlayer(request, async (tx, player) => {
      const item = await findOwn(tx, player, request.params.id);
      if (item.kind !== request.body.kind) throw new HttpError(422, say("errors.articleNotAd"));
      if (item.status !== "draft" && item.status !== "refused") throw new HttpError(409, say("errors.alreadySubmitted"));
      await tx.query("UPDATE press SET rubric = $2, title = $3, body = $4, days = $5, status = 'draft' WHERE id = $1", [item.id, ...values(request.body)]);
    });
  });

  app.post("/api/press/:id/submit", { schema: { params: byId } }, async (request) => {
    await asPlayer(request, async (tx, player) => {
      requireVoice(player);
      const item = await findOwn(tx, player, request.params.id);
      if (item.status !== "draft") throw new HttpError(409, item.status === "refused" ? say("errors.fixFirst") : say("errors.alreadySubmitted"));
      const { rows: [{ n }] } = await tx.query<{ n: string }>("SELECT count(*) AS n FROM press WHERE user_id = $1 AND kind = $2 AND status = 'submitted'", [player.user_id, item.kind]);
      if (Number(n) >= MAX_SUBMITTED) throw new HttpError(409, say("errors.tooManySubmitted", { n: MAX_SUBMITTED }));
      if (item.kind === "ad") {
        const gold = adPrice(item.days!)!;
        await pay(tx, item, -gold);
        if (item.class_id) await log(tx, item.class_id, player, "ad", { gold });
      }
      await tx.query("UPDATE press SET status = 'submitted', submitted_at = now(), refusal = NULL WHERE id = $1", [item.id]);
    });
  });

  app.delete("/api/press/:id", { schema: { params: byId } }, async (request) => {
    await asPlayer(request, async (tx, player) => {
      // A moderator removes an already published text.
      if (await isModerator(tx, player.user_id)) {
        const { rowCount } = await tx.query("DELETE FROM press WHERE id = $1 AND status = 'published'", [request.params.id]);
        if (rowCount) return;
      }
      const item = await findOwn(tx, player, request.params.id);
      // An ad that has not been published yet is refunded.
      if (item.kind === "ad" && (item.status === "submitted" || item.status === "accepted")) await pay(tx, item, adPrice(item.days!)!);
      await tx.query("DELETE FROM press WHERE id = $1", [item.id]);
    });
  });

  app.post(
    "/api/moderation/press/:id",
    { schema: { params: byId, body: object({ accept: flag, refusal: optional(integer(0, REFUSALS - 1)), note: optional(text(MAX_REASON)) }) } },
    async (request) => {
      await asPlayer(request, async (tx, player) => {
        await requireModerator(tx, player);
        const { accept, refusal = 0, note = "" } = request.body;
        const { rows: [item] } = await tx.query<Press>(`SELECT ${COLUMNS} FROM press WHERE id = $1 AND status = 'submitted' FOR UPDATE`, [request.params.id]);
        if (!item) throw new HttpError(409, say("errors.alreadyAnswered"));
        const reason = note.trim() ? say("events.refusal", { reason: refusalName(refusal), note: note.trim() }) : refusalName(refusal);
        const quoted = { title: item.kind === "ad" ? item.body : item.title };
        const answer = `events.${item.kind}${accept ? "Accepted" : "Refused"}`;
        await tx.query("UPDATE press SET status = $2, refusal = $3, decided_at = now() WHERE id = $1", [item.id, accept ? "accepted" : "refused", accept ? null : JSON.stringify(reason)]);
        if (!accept && item.kind === "ad") await pay(tx, item, adPrice(item.days!)!);
        await sendFromGame(tx, item.user_id, say(`${answer}.subject`), say(`${answer}.body`, accept ? quoted : { ...quoted, reason }));
      });
    },
  );
}
