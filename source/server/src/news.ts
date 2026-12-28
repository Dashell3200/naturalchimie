/** The Guildian Express: the cup, the week's best scores and the day's columns. */
import { categoryName, placeName, schoolName } from "@naturalchimie/common/names.ts";
import { say, type Text } from "@naturalchimie/common/text.ts";
import type { School } from "@naturalchimie/common/schools.ts";
import type { News } from "@naturalchimie/common/contract.ts";
import type { Mode } from "@naturalchimie/common/engine/modes.ts";
import { readPhoto } from "./christmas.ts";
import { raceVictories } from "./classRace.ts";
import { cupWeek, describeCup, pastCups, weekStart } from "./cup.ts";
import type { Tx } from "./db.ts";
import { HttpError } from "./errors.ts";
import { readData } from "./items.ts";
import { parisDay, parisInstant } from "./calendar.ts";
import { composeEdition, readAds, readArchives, readFrontPage } from "./press.ts";
import { recipes } from "./recipes.ts";
import { day, object, optional, type App } from "./routes.ts";
import { christmasBallPlace, currentSeason } from "./seasons.ts";
import { seeded, pick } from "./random.ts";
import { barterPlace } from "./barter.ts";
import type { AsPlayer } from "./asPlayer.ts";

const SCORES_SHOWN = 5;
/** Each game mode, under its name of the time, and the place where it is played. */
const BOARDS: { mode: Mode | null; name: Text; place: string | null }[] = [
  { mode: null, name: say("names.board.normal"), place: null },
  { mode: "ice", name: say("names.board.ice"), place: "apcol" },
  { mode: "dig", name: say("names.board.dig"), place: "jzcata" },
  { mode: "wind", name: say("names.board.wind"), place: "skobs" },
  { mode: "mission", name: say("names.board.mission"), place: "gmclim" },
];
const zooms = readData<{ id: string; item: string }[]>("zooms");
/** Recipes reserved for a quest or an event do not appear in the newspaper. */
const printable = recipes.filter((r) => !r.questOnly && !r.flash && r.id !== "beta");
const pickFor = <T>(rubric: string, day: string, from: T[]): T => pick(from, seeded(`${rubric}:${day}`));

async function bestScores(tx: Tx, week: number) {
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

/** News of the kingdom, with the sentences from texts.xml. */
async function readNews(tx: Tx, day: string) {
  const cups = (await pastCups(tx, day)).map((cup) => {
    const won = cup.winners.flatMap((w) => w.school ?? []);
    const times = (school: School) => won.filter((s) => s === school).length;
    const [most, ...others] = [...new Set(won)].sort((a, b) => times(b) - times(a));
    const text =
      others.length === 0 ? say("events.news.cupWon", { school: schoolName(most), n: won.length })
      : others.length === 1 ? say("events.news.cupShared", { school: schoolName(most), other: schoolName(others[0]) })
      : say("events.news.cupSplit", { first: schoolName(most), second: schoolName(others[0]), third: schoolName(others[1]) });
    return { day: cup.day, title: say("events.news.cup"), text };
  });
  const races = (await raceVictories(tx, day)).map(({ id, name, day }) => ({
    day, title: say("events.news.race"),
    text: say("events.news.raceWon", { id, name: name.replace(/[[\]*]/g, "") }),
  }));
  return [...cups, ...races].sort((a, b) => b.day.localeCompare(a.day));
}

export function registerNews(app: App, asPlayer: AsPlayer) {
  /** With no day requested, today's newspaper. Old issues keep their front page and their ads. */
  app.get("/api/news", { schema: { querystring: object({ day: optional(day) }) } }, (request) =>
    asPlayer<News>(request, async (tx, player) => {
      const today = parisDay();
      await composeEdition(tx, today);
      const archives = await readArchives(tx);
      const day = request.query.day ?? today;
      if (!archives.includes(day)) throw new HttpError(404, say("errors.unknownIssue"));
      const recipe = pickFor("recipe", day, printable);
      const zoom = pickFor("zoom", day, zooms);
      return {
        day,
        today: day === today,
        archives,
        news: await readNews(tx, day),
        pastCups: (await pastCups(tx, day)).map((cup) => ({ ...cup, winners: cup.winners.map((w) => ({ ...w, school: w.school && schoolName(w.school) })) })),
        article: await readFrontPage(tx, day),
        ads: await readAds(tx, day),
        photo: await readPhoto(tx, day),
        balls: day === today && currentSeason() === "xmas" ? placeName(christmasBallPlace(day)) : null,
        cup: await describeCup(tx, player),
        barter: { id: barterPlace(day), name: placeName(barterPlace(day)) },
        boards: await bestScores(tx, cupWeek(day)),
        zoom: { item: zoom.item, title: say(`zooms.${zoom.id}.title`), text: say(`zooms.${zoom.id}.text`) },
        recipe: { name: recipe.name, category: categoryName(recipe.category), description: recipe.description, flavor: recipe.flavor },
      };
    }),
  );
}
