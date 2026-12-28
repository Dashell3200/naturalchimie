/** Sends the players' counters to Eternaltwin, which shows them, with their titles, on the profile of each member. */
import { counterName, titleName } from "@naturalchimie/common/names.ts";
import type { Text } from "@naturalchimie/common/text.ts";
import { readFileSync } from "node:fs";
import { goals } from "./counters.ts";
import type { Db } from "../../core/db.ts";
import type { Catalog, Eternaltwin, Translated } from "../../core/eternaltwin.ts";

/** The languages Eternaltwin knows among those of the game. It shows the English text to the others. */
const LANGUAGES = { fr: "fr-FR", en: "en-US", es: "es-SP", de: "de-DE" };
/** Points of the first title of a counter, the second, and so on. Eternaltwin brings the total of every game to 1,000. */
const POINTS = [10, 20, 40, 80];
/** Most players one call can carry. */
const BATCH = 100;

/** The only texts the server reads: it sends them outside, where the browser cannot translate them. */
export function buildCatalog(): Catalog {
  const names = Object.entries(LANGUAGES).map(([language, locale]) =>
    [locale, JSON.parse(readFileSync(new URL(`../../../../client/translation/${language}/names.json`, import.meta.url), "utf8")) as Record<string, string>] as const);
  const translate = (name: Text): Translated => Object.fromEntries(names.map(([locale, texts]) => [locale, texts["say" in name ? name.say.replace(/^names\./, "") : ""]]));
  return {
    stats: goals.map(({ id, titles }) => ({
      key: id,
      name: translate(counterName(id)),
      goals: titles.map((at, i) => ({ score: at, points: POINTS[Math.min(i, POINTS.length - 1)], title: translate(titleName(`${id}:${at}`)) })),
    })),
  };
}

/** Sends the totals of the players whose counters moved, and all of them once a day, to mend what was lost there. Sent twice, a total changes nothing. */
export async function sendStatistics(db: Db, eternaltwin: Eternaltwin): Promise<void> {
  for (let last = 0; ; ) {
    const { rows } = await db.query<{ user_id: number; subject: string; at: Date; stats: Record<string, number> }>(
      `SELECT user_id, subject, now() AS at, json_object_agg(counter, value) AS stats FROM identities JOIN counters USING (user_id)
       WHERE provider = 'eternaltwin' AND user_id > $1 AND counter = ANY($3) GROUP BY user_id, subject, statistics_sent_at
       HAVING max(changed_at) > coalesce(statistics_sent_at, '-infinity') OR statistics_sent_at < now() - interval '1 day' ORDER BY user_id LIMIT $2`,
      [last, BATCH, goals.map(({ id }) => id)],
    );
    if (!rows.length) return;
    await eternaltwin.sendStatistics(rows.map(({ subject, stats }) => ({ user_id: subject, stats })));
    // A change dates from the start of its transaction: one that was still open is caught next time.
    await db.query("UPDATE identities SET statistics_sent_at = $2::timestamptz - interval '10 seconds' WHERE provider = 'eternaltwin' AND user_id = ANY($1)", [rows.map((r) => r.user_id), rows[0].at]);
    last = rows.at(-1)!.user_id;
  }
}

/** Every minute, without ever making a player wait. What fails is sent the next time. */
export function keepSending(db: Db, eternaltwin: Eternaltwin, onError: (error: unknown) => void): () => void {
  let ready = false;
  let busy = false;
  const turn = async () => {
    if (busy) return;
    busy = true;
    try {
      if (!ready) await eternaltwin.sendCatalog(buildCatalog());
      ready = true;
      await sendStatistics(db, eternaltwin);
    } catch (error) {
      onError(error);
    } finally {
      busy = false;
    }
  };
  const timer = setInterval(turn, 60_000);
  void turn();
  return () => clearInterval(timer);
}
