/** Articles et petites annonces des joueurs dans le Guildian Express. */
import type { FastifyInstance } from "fastify";
import { AD_PRICES, adPrice, ARTICLE_RUBRICS, MAX_AD, MAX_ARTICLE, MAX_ARTICLE_TITLE, MAX_REASON, MAX_SUBMITTED, REFUSALS } from "../community.ts";
import { drawPhoto } from "./christmas.ts";
import { log, ownClass } from "./classes.ts";
import type { Tx } from "./db.ts";
import { HttpError } from "./errors.ts";
import { sendFromGame } from "./messages.ts";
import { isModerator, requireModerator, requireVoice } from "./moderation.ts";
import type { AsPlayer } from "./asPlayer.ts";
import type { Player } from "./player.ts";
import { change } from "./wallet.ts";

const MAX_DRAFTS = 20;
/** Annonces montrées le même jour. Les autres attendent leur tour. */
const ADS_SHOWN = 8;
const ARCHIVES_KEPT = 60;
const FROM = "Guildian Express";

type Press = {
  id: number; user_id: number; class_id: number | null; kind: "article" | "ad"; rubric: number | null; title: string; body: string; days: number | null;
  status: "draft" | "submitted" | "accepted" | "refused" | "published"; refusal: string | null; published_on: string | null;
};
// La date sort en texte : elle ne dépend alors d'aucun fuseau horaire.
const COLUMNS = "id, user_id, class_id, kind, rubric, title, body, days, status, refusal, published_on::text AS published_on";
const describe = (p: Press) => ({
  id: p.id, kind: p.kind, rubric: p.rubric, title: p.title, body: p.body, days: p.days, status: p.status, refusal: p.refusal, publishedOn: p.published_on, forClass: p.class_id !== null,
});

/** Paie une annonce, ou la rembourse si `gold` est positif. */
async function pay(tx: Tx, item: Press, gold: number): Promise<void> {
  if (item.class_id === null) return change(tx, item.user_id, { gold }, `press:${item.id}`);
  const { rowCount } = await tx.query("UPDATE classes SET gold = gold + $2 WHERE id = $1 AND gold + $2 >= 0", [item.class_id, gold]);
  if (!rowCount) throw new HttpError(409, "Le coffre de la classe n'a pas assez de kubors.");
}

async function findOwn(tx: Tx, player: Player, id: number): Promise<Press> {
  const { rows: [item] } = await tx.query<Press>(`SELECT ${COLUMNS} FROM press WHERE id = $1 FOR UPDATE`, [id]);
  if (item?.class_id) {
    const schoolClass = await ownClass(tx, player, "scribe");
    if (schoolClass.id === item.class_id) return item;
  } else if (item?.user_id === player.user_id) return item;
  throw new HttpError(404, "Vous ne pouvez pas accéder à cet article ou cette annonce.");
}

/**
 * Compose le journal du jour à sa première lecture : le plus ancien article accepté fait la une,
 * et les annonces en attente prennent les places libres.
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
    await sendFromGame(tx, article.user_id, `${FROM} : article publié`, `Bonne nouvelle, votre article « ${article.title} » fait aujourd'hui la une du Guildian Express !`);
  }
  for (const ad of await publish("ad", ADS_SHOWN - (await readAds(tx, day)).length)) {
    await sendFromGame(tx, ad.user_id, `${FROM} : annonce publiée`, "Bonne nouvelle, une de vos petites annonces est parue aujourd'hui dans le Guildian Express !");
  }
}

export const readAds = async (tx: Tx, day: string) =>
  (await tx.query<{ id: number; body: string; author: string; school_class: string | null }>(
    `SELECT press.id, body, username AS author, classes.name AS school_class FROM press JOIN users ON users.id = user_id LEFT JOIN classes ON classes.id = class_id
     WHERE kind = 'ad' AND status = 'published' AND published_on <= $1::date AND published_on + days > $1::date ORDER BY published_on DESC, press.id DESC`,
    [day],
  )).rows.map(({ id, body, author, school_class }) => ({ id, body, author, className: school_class }));

/** Jours des derniers numéros, du plus récent au plus ancien. */
export const readArchives = async (tx: Tx) =>
  (await tx.query<{ day: string }>("SELECT day::text FROM editions ORDER BY editions.day DESC LIMIT $1", [ARCHIVES_KEPT])).rows.map((r) => r.day);

/** Article à la une. Faute de nouveauté, le dernier paru y reste. */
export async function readFrontPage(tx: Tx, day: string) {
  const { rows: [article] } = await tx.query<Press & { author: string }>(
    `SELECT press.id, rubric, title, body, username AS author, published_on::text AS published_on FROM press JOIN users ON users.id = user_id
     WHERE kind = 'article' AND status = 'published' AND published_on <= $1 ORDER BY press.published_on DESC, press.id DESC LIMIT 1`,
    [day],
  );
  return article ? { id: article.id, rubric: ARTICLE_RUBRICS[article.rubric!], title: article.title, body: article.body, author: article.author, publishedOn: article.published_on! } : null;
}

export function registerPress(app: FastifyInstance, asPlayer: AsPlayer) {
  const params = { type: "object", properties: { id: { type: "integer", minimum: 1 } } } as const;
  type Draft = { kind: "article"; rubric: number; title: string; body: string } | { kind: "ad"; days: number; body: string; forClass?: boolean };
  const body = { type: "string", minLength: 1, pattern: "\\S" } as const;
  const draft = {
    oneOf: [
      {
        type: "object", required: ["kind", "rubric", "title", "body"], additionalProperties: false,
        properties: { kind: { const: "article" }, rubric: { type: "integer", minimum: 0, maximum: ARTICLE_RUBRICS.length - 1 }, title: { ...body, maxLength: MAX_ARTICLE_TITLE }, body: { ...body, maxLength: MAX_ARTICLE } },
      },
      {
        type: "object", required: ["kind", "days", "body"], additionalProperties: false,
        properties: { kind: { const: "ad" }, days: { enum: AD_PRICES.map((p) => p.days) }, body: { ...body, maxLength: MAX_AD }, forClass: { type: "boolean" } },
      },
    ],
  };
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

  app.post<{ Body: Draft }>("/api/press", { schema: { body: draft } }, async (request, reply) => {
    const created = await asPlayer(request, async (tx, player) => {
      const d = request.body;
      const classId = d.kind === "ad" && d.forClass ? (await ownClass(tx, player, "scribe")).id : null;
      const { rows: [{ n }] } = await tx.query<{ n: string }>("SELECT count(*) AS n FROM press WHERE user_id = $1 AND status IN ('draft', 'refused')", [player.user_id]);
      if (Number(n) >= MAX_DRAFTS) throw new HttpError(409, "Vous avez trop de brouillons. Effacez-en avant d'écrire à nouveau.");
      const { rows } = await tx.query<{ id: number }>("INSERT INTO press (user_id, class_id, kind, rubric, title, body, days) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id", [player.user_id, classId, d.kind, ...values(d)]);
      return rows[0];
    });
    return reply.code(201).send(created);
  });

  app.post<{ Params: { id: number }; Body: Draft }>("/api/press/:id", { schema: { params, body: draft } }, async (request, reply) => {
    await asPlayer(request, async (tx, player) => {
      const item = await findOwn(tx, player, request.params.id);
      if (item.kind !== request.body.kind) throw new HttpError(422, "Un article ne devient pas une annonce.");
      if (item.status !== "draft" && item.status !== "refused") throw new HttpError(409, "Ce texte est déjà parti au journal.");
      await tx.query("UPDATE press SET rubric = $2, title = $3, body = $4, days = $5, status = 'draft' WHERE id = $1", [item.id, ...values(request.body)]);
    });
    return reply.code(204).send();
  });

  app.post<{ Params: { id: number } }>("/api/press/:id/submit", { schema: { params } }, async (request, reply) => {
    await asPlayer(request, async (tx, player) => {
      requireVoice(player);
      const item = await findOwn(tx, player, request.params.id);
      if (item.status !== "draft") throw new HttpError(409, item.status === "refused" ? "Corrigez d'abord ce texte." : "Ce texte est déjà parti au journal.");
      const { rows: [{ n }] } = await tx.query<{ n: string }>("SELECT count(*) AS n FROM press WHERE user_id = $1 AND kind = $2 AND status = 'submitted'", [player.user_id, item.kind]);
      if (Number(n) >= MAX_SUBMITTED) throw new HttpError(409, `Le comité de publication a déjà ${MAX_SUBMITTED} de vos textes à lire. Attendez sa réponse.`);
      if (item.kind === "ad") {
        const gold = adPrice(item.days!)!;
        await pay(tx, item, -gold);
        if (item.class_id) await log(tx, item.class_id, player, "ad", { gold });
      }
      await tx.query("UPDATE press SET status = 'submitted', submitted_at = now(), refusal = NULL WHERE id = $1", [item.id]);
    });
    return reply.code(204).send();
  });

  app.delete<{ Params: { id: number } }>("/api/press/:id", { schema: { params } }, async (request, reply) => {
    await asPlayer(request, async (tx, player) => {
      // Un modérateur retire un texte déjà paru.
      if (await isModerator(tx, player.user_id)) {
        const { rowCount } = await tx.query("DELETE FROM press WHERE id = $1 AND status = 'published'", [request.params.id]);
        if (rowCount) return;
      }
      const item = await findOwn(tx, player, request.params.id);
      // Une annonce qui n'est pas encore parue est remboursée.
      if (item.kind === "ad" && (item.status === "submitted" || item.status === "accepted")) await pay(tx, item, adPrice(item.days!)!);
      await tx.query("DELETE FROM press WHERE id = $1", [item.id]);
    });
    return reply.code(204).send();
  });

  app.post<{ Params: { id: number }; Body: { accept: boolean; refusal?: number; note?: string } }>(
    "/api/moderation/press/:id",
    {
      schema: {
        params,
        body: {
          type: "object", required: ["accept"], additionalProperties: false,
          properties: { accept: { type: "boolean" }, refusal: { type: "integer", minimum: 0, maximum: REFUSALS.length - 1 }, note: { type: "string", maxLength: MAX_REASON } },
        },
      },
    },
    async (request, reply) => {
      await asPlayer(request, async (tx, player) => {
        await requireModerator(tx, player);
        const { accept, refusal = 0, note = "" } = request.body;
        const { rows: [item] } = await tx.query<Press>(`SELECT ${COLUMNS} FROM press WHERE id = $1 AND status = 'submitted' FOR UPDATE`, [request.params.id]);
        if (!item) throw new HttpError(409, "Un autre modérateur a déjà répondu.");
        const what = item.kind === "ad" ? "annonce" : "article";
        const quoted = item.kind === "ad" ? `Votre petite annonce « ${item.body} »` : `Votre article « ${item.title} »`;
        const reason = [REFUSALS[refusal], note.trim()].filter(Boolean).join(" ");
        await tx.query("UPDATE press SET status = $2, refusal = $3, decided_at = now() WHERE id = $1", [item.id, accept ? "accepted" : "refused", accept ? null : reason]);
        if (accept) {
          await sendFromGame(tx, item.user_id, `${FROM} : ${what} accepté${item.kind === "ad" ? "e" : ""}`, `${quoted} vient d'être validé${item.kind === "ad" ? "e" : ""} par le comité de publication. Vous serez informé de sa parution par un message.`);
          return;
        }
        if (item.kind === "ad") await pay(tx, item, adPrice(item.days!)!);
        await sendFromGame(
          tx, item.user_id, `${FROM} : ${what} refusé${item.kind === "ad" ? "e" : ""}`,
          `${quoted} n'a pas été retenu${item.kind === "ad" ? "e" : ""} par le comité de publication pour la raison suivante :\n\n${reason}\n\n${item.kind === "ad" ? "Les kubors dépensés ont été remboursés. Vous pouvez la corriger et la" : "Vous pouvez le corriger et le"} proposer à nouveau.`,
        );
      });
      return reply.code(204).send();
    },
  );
}
