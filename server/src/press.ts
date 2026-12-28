/** Players' articles and classified ads in the Guildian Express. */
import { refusalName, rubricName } from "@naturalchimie/common/names.ts";
import { say } from "@naturalchimie/common/text.ts";
import type { Created, News, PressItem } from "@naturalchimie/common/contract.ts";
import { AD_PRICES, adPrice, ARTICLE_RUBRICS, MAX_AD, MAX_ARTICLE, MAX_ARTICLE_TITLE, MAX_REASON, MAX_SUBMITTED, REFUSALS } from "@naturalchimie/common/community.ts";
import { drawPhoto } from "./christmas.ts";
import { log, ownClass, changeChest } from "./classes.ts";
import type { Tx } from "./db.ts";
import { HttpError } from "./errors.ts";
import { sendFromGame } from "./messages.ts";
import { isModerator, requireModerator, requireVoice } from "./moderation.ts";
import type { AsPlayer } from "./asPlayer.ts";
import type { Player } from "./player.ts";
import { byId, either, flag, integer, object, oneOf, optional, text, writing, type App, type ValueOf } from "./routes.ts";
import { change } from "./wallet.ts";

const MAX_DRAFTS = 20;
/** Ads shown on the same day. The others wait their turn. */
const ADS_SHOWN = 8;
const ARCHIVES_KEPT = 60;

type Press = {
  id: number; user_id: number; class_id: number | null; published_on: string | null;
} & Pick<PressItem, "kind" | "rubric" | "title" | "body" | "days" | "status" | "refusal">;
// The date comes out as text: it then depends on no time zone.
const COLUMNS = "id, user_id, class_id, kind, rubric, title, body, days, status, refusal, published_on::text AS published_on";
const describe = (p: Press): PressItem => ({
  id: p.id, kind: p.kind, rubric: p.rubric, title: p.title, body: p.body, days: p.days, status: p.status, refusal: p.refusal, publishedOn: p.published_on, forClass: p.class_id !== null,
});

/** Charges for an ad, or refunds it if `gold` is positive. */
async function pay(tx: Tx, item: Press, gold: number): Promise<void> {
  if (item.class_id === null) return change(tx, item.user_id, { gold }, `press:${item.id}`);
  await changeChest(tx, item.class_id, { gold });
}

async function findOwn(tx: Tx, player: Player, id: number): Promise<Press> {
  const { rows: [item] } = await tx.query<Press>(`SELECT ${COLUMNS} FROM press WHERE id = $1 FOR UPDATE`, [id]);
  if (item?.class_id) {
    const schoolClass = await ownClass(tx, player, "scribe");
    if (schoolClass.id === item.class_id) return item;
  } else if (item?.user_id === player.user_id) return item;
  throw new HttpError(404, say("errors.notYourText"));
}

/**
 * Composes the day's newspaper on its first reading: the oldest accepted article makes the front page,
 * and pending ads take the free slots.
 */
export async function composeEdition(tx: Tx, day: string): Promise<void> {
  const isReady = async () => (await tx.query("SELECT 1 FROM editions WHERE day = $1", [day])).rowCount;
  if (await isReady()) return;
  await tx.query("SELECT pg_advisory_xact_lock(727277)");
  if (await isReady()) return;
  await tx.query("INSERT INTO editions (day) VALUES ($1)", [day]);
  await drawPhoto(tx, day);
  const publish = async (kind: Press["kind"], count: number) =>
    (await tx.query<Press>(
      `UPDATE press SET status = 'published', published_on = $1 WHERE id IN (SELECT id FROM press WHERE kind = $2 AND status = 'accepted' ORDER BY decided_at, id LIMIT $3) RETURNING ${COLUMNS}`,
      [day, kind, count],
    )).rows;
  for (const article of await publish("article", 1)) {
    await sendFromGame(tx, article.user_id, say("events.articlePublished.subject"), say("events.articlePublished.body", { title: article.title }));
  }
  for (const ad of await publish("ad", ADS_SHOWN - (await readAds(tx, day)).length)) {
    await sendFromGame(tx, ad.user_id, say("events.adPublished.subject"), say("events.adPublished.body"));
  }
}

export const readAds = async (tx: Tx, day: string) =>
  (await tx.query<{ id: number; body: string; author: string; school_class: string | null }>(
    `SELECT press.id, body, username AS author, classes.name AS school_class FROM press JOIN users ON users.id = user_id LEFT JOIN classes ON classes.id = class_id
     WHERE kind = 'ad' AND status = 'published' AND published_on <= $1::date AND published_on + days > $1::date ORDER BY published_on DESC, press.id DESC`,
    [day],
  )).rows.map(({ id, body, author, school_class }) => ({ id, body, author, className: school_class }));

/** Days of the latest issues, from the most recent to the oldest. */
export const readArchives = async (tx: Tx) =>
  (await tx.query<{ day: string }>("SELECT day::text FROM editions ORDER BY editions.day DESC LIMIT $1", [ARCHIVES_KEPT])).rows.map((r) => r.day);

/** Front page article. When there is nothing new, the last one published stays there. */
export async function readFrontPage(tx: Tx, day: string): Promise<News["article"]> {
  const { rows: [article] } = await tx.query<Press & { author: string }>(
    `SELECT press.id, rubric, title, body, username AS author, published_on::text AS published_on FROM press JOIN users ON users.id = user_id
     WHERE kind = 'article' AND status = 'published' AND published_on <= $1 ORDER BY press.published_on DESC, press.id DESC LIMIT 1`,
    [day],
  );
  return article ? { id: article.id, rubric: rubricName(article.rubric!), title: article.title, body: article.body, author: article.author, publishedOn: article.published_on! } : null;
}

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
