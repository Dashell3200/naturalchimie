/** The newspaper's rankings: by place, of the week or of all time, among everyone, one's school or one's contacts. */
import { placeName } from "@naturalchimie/common/names.ts";
import type { School } from "@naturalchimie/common/schools.ts";
import { pageCount } from "@naturalchimie/common/paging.ts";
import type { Rankings } from "@naturalchimie/common/contract.ts";
import { parisInstant } from "../core/calendar.ts";
import { cupWeek, weekStart } from "../models/world/cup.ts";
import { openPlaces } from "../models/world/places.ts";
import { findUser } from "../models/player/player.ts";
import { object, oneOf, optional, pageNumber, USERNAME, withDefault, type App } from "../core/routes.ts";
import type { AsPlayer } from "./asPlayer.ts";

const PER_PAGE = 20;
const EVERYWHERE = "partout";

export function registerRankings(app: App, asPlayer: AsPlayer) {
  const query = object({
    place: withDefault(oneOf([EVERYWHERE, ...openPlaces.map((p) => p.id)]), EVERYWHERE),
    period: withDefault(oneOf(["week", "ever"]), "week"),
    among: withDefault(oneOf(["all", "school", "contacts"]), "all"),
    page: optional(pageNumber),
    search: optional(USERNAME),
  });

  app.get("/api/rankings", { schema: { querystring: query } }, (request) =>
    asPlayer<Rankings>(request, async (tx, player) => {
      const { place, period, among, search } = request.query;
      const wanted = search?.trim() ? await findUser(tx, search.trim()) : null;
      const values: unknown[] = [];
      const value = (v: unknown) => `$${values.push(v)}`;
      // A quest can change the play, and each mode counts its points in its own way: « Partout » gathers the normal plays.
      const filters = ["status = 'finished'", "quest IS NULL", "score > 0", place === EVERYWHERE ? "config->>'mode' IS NULL" : `place_id = ${value(place)}`];
      if (period === "week") filters.push(`ended_at >= ${value(parisInstant(weekStart(cupWeek())))}`);
      if (among === "school") filters.push(`user_id IN (SELECT user_id FROM players WHERE school = ${value(player.school)})`);
      if (among === "contacts") filters.push(`user_id IN (SELECT contact_id FROM contacts WHERE user_id = ${value(player.user_id)} UNION SELECT ${value(player.user_id)})`);
      const ranked = `ranked AS (
        SELECT *, row_number() OVER (ORDER BY score DESC, ended_at, user_id)::int AS position, count(*) OVER ()::int AS total FROM (
          SELECT DISTINCT ON (user_id) user_id, score, place_id, ended_at FROM plays WHERE ${filters.join(" AND ")} ORDER BY user_id, score DESC, ended_at
        ) AS best)`;
      const found = wanted && (await tx.query<{ position: number }>(`WITH ${ranked} SELECT position FROM ranked WHERE user_id = ${value(wanted.id)}`, values)).rows[0];
      if (wanted) values.pop();
      const at = request.query.page ?? (found ? Math.ceil(found.position / PER_PAGE) : 1);
      const { rows } = await tx.query<{ user_id: number; username: string; school: School; score: number; place_id: string; ended_at: Date; position: number; total: number }>(
        `WITH ${ranked} SELECT ranked.*, username, school FROM ranked JOIN users ON id = ranked.user_id JOIN players ON players.user_id = ranked.user_id
         ORDER BY position LIMIT ${value(PER_PAGE)} OFFSET ${value((at - 1) * PER_PAGE)}`,
        values,
      );
      return {
        places: openPlaces.map(({ id, school }) => ({ id, name: placeName(id), school })),
        page: at,
        pages: pageCount(rows[0]?.total ?? 0, PER_PAGE),
        /** The searched player has no score here. */
        missing: wanted && !found && request.query.page === undefined ? wanted.username : null,
        scores: rows.map((r) => ({
          position: r.position, username: r.username, school: r.school, score: r.score, place: placeName(r.place_id), at: r.ended_at.toISOString(),
          highlight: wanted ? r.user_id === wanted.id : r.user_id === player.user_id,
        })),
      };
    }),
  );
}
