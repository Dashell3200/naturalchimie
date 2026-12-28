/** Les classements du journal : par lieu, de la semaine ou de toujours, parmi tous, son école ou ses contacts. */
import type { FastifyInstance } from "fastify";
import { parisInstant } from "./calendar.ts";
import { cupWeek, weekStart } from "./cup.ts";
import { findUser } from "./moderation.ts";
import { openPlaces, placeName } from "./places.ts";
import type { School } from "./schools.ts";
import type { AsPlayer } from "./asPlayer.ts";

const PER_PAGE = 20;
const EVERYWHERE = "partout";

export function registerRankings(app: FastifyInstance, asPlayer: AsPlayer) {
  type Query = { place: string; period: "week" | "ever"; among: "all" | "school" | "contacts"; page?: number; search?: string };
  const query = {
    type: "object",
    properties: {
      place: { enum: [EVERYWHERE, ...openPlaces.map((p) => p.id)], default: EVERYWHERE },
      period: { enum: ["week", "ever"], default: "week" },
      among: { enum: ["all", "school", "contacts"], default: "all" },
      page: { type: "integer", minimum: 1, maximum: 100_000 },
      search: { type: "string", maxLength: 20 },
    },
  } as const;

  app.get<{ Querystring: Query }>("/api/rankings", { schema: { querystring: query } }, (request) =>
    asPlayer(request, async (tx, player) => {
      const { place, period, among, search } = request.query;
      const wanted = search?.trim() ? await findUser(tx, search.trim()) : null;
      const values: unknown[] = [];
      const value = (v: unknown) => `$${values.push(v)}`;
      // Une quête peut changer la partie, et chaque mode compte ses points à sa façon : « Partout » réunit les parties normales.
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
        places: openPlaces.map(({ id, name, school }) => ({ id, name, school })),
        page: at,
        pages: Math.max(1, Math.ceil((rows[0]?.total ?? 0) / PER_PAGE)),
        /** Le joueur cherché n'a pas de score ici. */
        missing: wanted && !found && request.query.page === undefined ? wanted.username : null,
        scores: rows.map((r) => ({
          position: r.position, username: r.username, school: r.school, score: r.score, place: placeName(r.place_id), at: r.ended_at,
          highlight: wanted ? r.user_id === wanted.id : r.user_id === player.user_id,
        })),
      };
    }),
  );
}
