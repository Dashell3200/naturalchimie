/** The Guildian Express: the cup, the week's best scores and the day's columns. */
import { placeName } from "@naturalchimie/common/names.ts";
import { say, type Text } from "@naturalchimie/common/text.ts";
import type { School } from "@naturalchimie/common/schools.ts";
import type { Mode } from "@naturalchimie/common/engine/modes.ts";
import { weekStart } from "../world/cup.ts";
import type { Tx } from "../../core/db.ts";
import { readData } from "../world/items.ts";
import { parisInstant } from "../../core/calendar.ts";
import { recipes } from "../world/recipes.ts";

const SCORES_SHOWN = 5;
/** Each game mode, under its name of the time, and the place where it is played. */
const BOARDS: { mode: Mode | null; name: Text; place: string | null }[] = [
  { mode: null, name: say("names.board.normal"), place: null },
  { mode: "ice", name: say("names.board.ice"), place: "apcol" },
  { mode: "dig", name: say("names.board.dig"), place: "jzcata" },
  { mode: "wind", name: say("names.board.wind"), place: "skobs" },
  { mode: "mission", name: say("names.board.mission"), place: "gmclim" },
];
export const zooms = readData<{ id: string; item: string }[]>("zooms");
/** Recipes reserved for a quest or an event do not appear in the newspaper. */
export const printable = recipes.filter((r) => !r.questOnly && !r.flash && r.id !== "beta");

export async function bestScores(tx: Tx, week: number) {
  // A quest can change the play: its scores are not comparable to the others.
  const { rows } = await tx.query<{ mode: Mode | null; username: string; school: School; score: number }>(
    `SELECT mode, username, school, score FROM (
       SELECT mode, user_id, score, row_number() OVER (PARTITION BY mode ORDER BY score DESC, ended_at) AS position FROM (
         SELECT DISTINCT ON (config->>'mode', user_id) config->>'mode' AS mode, user_id, score, ended_at FROM plays
         WHERE status = 'finished' AND quest IS NULL AND ended_at >= $1 AND ended_at < $3
         ORDER BY config->>'mode', user_id, score DESC, ended_at
       ) AS best
     ) AS ranked JOIN users ON users.id = ranked.user_id JOIN players ON players.user_id = ranked.user_id WHERE position <= $2 ORDER BY position`,
    [parisInstant(weekStart(week)), SCORES_SHOWN, parisInstant(weekStart(week + 1))],
  );
  return BOARDS.map(({ mode, name, place }) => ({
    name,
    place: place ? placeName(place) : null,
    scores: rows.filter((r) => r.mode === mode).map(({ username, school, score }) => ({ username, school, score })),
  }));
}
