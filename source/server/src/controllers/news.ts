import { categoryName, placeName, schoolName } from "@naturalchimie/common/names.ts";
import { say } from "@naturalchimie/common/text.ts";
import type { School } from "@naturalchimie/common/schools.ts";
import type { News } from "@naturalchimie/common/contract.ts";
import { readPhoto } from "../models/world/christmas.ts";
import { raceVictories } from "../models/classes/classRace.ts";
import { cupWeek, describeCup, pastCups } from "../models/world/cup.ts";
import type { Tx } from "../core/db.ts";
import { HttpError } from "../core/errors.ts";
import { parisDay } from "../core/calendar.ts";
import { composeEdition, readAds, readArchives, readFrontPage } from "../models/community/press.ts";
import { day, object, optional, type App } from "../core/routes.ts";
import { christmasBallPlace, currentSeason } from "../models/world/seasons.ts";
import { seeded, pick } from "../core/random.ts";
import { barterPlace } from "../models/world/barter.ts";
import type { AsPlayer } from "./asPlayer.ts";
import { zooms, printable, bestScores } from "../models/community/news.ts";

const pickFor = <T>(rubric: string, day: string, from: T[]): T => pick(from, seeded(`${rubric}:${day}`));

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
