/** Le Guildian Express : la coupe, les meilleurs scores de la semaine et les rubriques du jour. */
import type { FastifyInstance } from "fastify";
import type { Mode } from "../engine/modes.ts";
import { readPhoto } from "./christmas.ts";
import { cupWeek, describeCup, weekStart } from "./cup.ts";
import type { Tx } from "./db.ts";
import { readData } from "./items.ts";
import { findPlace, placeName } from "./places.ts";
import { parisToday } from "./race.ts";
import { composeEdition, readAds, readFrontPage } from "./press.ts";
import { categoryName } from "./ranks.ts";
import { recipes } from "./recipes.ts";
import { christmasBallPlace, currentSeason } from "./seasons.ts";
import { seeded } from "./seeded.ts";
import { trocPlace } from "./troc.ts";
import type { AsPlayer } from "./wallet.ts";

const SCORES_SHOWN = 5;
/** Lieu de chaque mode de jeu, et jeu ordinaire partout ailleurs. */
const BOARDS: { mode: Mode | null; place: string | null }[] = [
  { mode: null, place: null },
  { mode: "ice", place: "apcol" },
  { mode: "dig", place: "jzcata" },
  { mode: "wind", place: "skobs" },
  { mode: "mission", place: "gmclim" },
];
const zooms = readData<{ id: string; title: string; item: string; text: string }[]>("zooms");
/** Les recettes réservées à une quête ou à un événement ne paraissent pas dans le journal. */
const printable = recipes.filter((r) => !r.questOnly && !r.flash && r.id !== "beta");
const pick = <T>(rubric: string, day: string, from: T[]): T => from[seeded(`${rubric}:${day}`).next(from.length)];

async function bestScores(tx: Tx) {
  // Une quête peut changer la partie : ses scores ne se comparent pas aux autres.
  const { rows } = await tx.query<{ mode: Mode | null; username: string; score: number }>(
    `SELECT mode, username, score FROM (
       SELECT mode, user_id, score, row_number() OVER (PARTITION BY mode ORDER BY score DESC, ended_at) AS position FROM (
         SELECT DISTINCT ON (config->>'mode', user_id) config->>'mode' AS mode, user_id, score, ended_at FROM plays
         WHERE status = 'finished' AND quest IS NULL AND ended_at >= $1::date::timestamp AT TIME ZONE 'Europe/Paris'
         ORDER BY config->>'mode', user_id, score DESC, ended_at
       ) AS best
     ) AS ranked JOIN users ON users.id = user_id WHERE position <= $2 ORDER BY position`,
    [weekStart(cupWeek()), SCORES_SHOWN],
  );
  return BOARDS.map(({ mode, place }) => ({
    place: place && findPlace(place).name,
    scores: rows.filter((r) => r.mode === mode).map(({ username, score }) => ({ username, score })),
  }));
}

export function registerNews(app: FastifyInstance, asPlayer: AsPlayer) {
  app.get("/api/news", (request) =>
    asPlayer(request, async (tx, player) => {
      const day = parisToday();
      await composeEdition(tx, day);
      const recipe = pick("recipe", day, printable);
      return {
        day,
        article: await readFrontPage(tx, day),
        ads: await readAds(tx, day),
        photo: await readPhoto(tx, day),
        balls: currentSeason() === "xmas" ? placeName(christmasBallPlace(day)) : null,
        cup: await describeCup(tx, player),
        troc: { id: trocPlace(day), name: placeName(trocPlace(day)) },
        boards: await bestScores(tx),
        zoom: pick("zoom", day, zooms),
        recipe: { name: recipe.name, category: categoryName(recipe.category), description: recipe.description, flavor: recipe.flavor },
      };
    }),
  );
}
