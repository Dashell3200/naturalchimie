/** Players' articles and classified ads in the Guildian Express. */
import { rubricName } from "@naturalchimie/common/names.ts";
import { say } from "@naturalchimie/common/text.ts";
import type { News, PressItem } from "@naturalchimie/common/contract.ts";
import { drawPhoto } from "../world/christmas.ts";
import { ownClass, changeChest } from "../classes/classes.ts";
import type { Tx } from "../../core/db.ts";
import { HttpError } from "../../core/errors.ts";
import { sendFromGame } from "./letters.ts";
import type { Player } from "../player/player.ts";
import { change } from "../player/wallet.ts";

export const MAX_DRAFTS = 20;
/** Ads shown on the same day. The others wait their turn. */
const ADS_SHOWN = 8;
const ARCHIVES_KEPT = 60;

export type Press = {
  id: number; user_id: number; class_id: number | null; published_on: string | null;
} & Pick<PressItem, "kind" | "rubric" | "title" | "body" | "days" | "status" | "refusal">;
// The date comes out as text: it then depends on no time zone.
export const COLUMNS = "id, user_id, class_id, kind, rubric, title, body, days, status, refusal, published_on::text AS published_on";
export const describe = (p: Press): PressItem => ({
  id: p.id, kind: p.kind, rubric: p.rubric, title: p.title, body: p.body, days: p.days, status: p.status, refusal: p.refusal, publishedOn: p.published_on, forClass: p.class_id !== null,
});

/** Charges for an ad, or refunds it if `gold` is positive. */
export async function pay(tx: Tx, item: Press, gold: number): Promise<void> {
  if (item.class_id === null) return change(tx, item.user_id, { gold }, `press:${item.id}`);
  await changeChest(tx, item.class_id, { gold });
}

export async function findOwn(tx: Tx, player: Player, id: number): Promise<Press> {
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
