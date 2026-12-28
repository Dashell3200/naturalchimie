/** Le Guildian Express : la coupe, les meilleurs scores de la semaine et les rubriques du jour. */
import type { FastifyInstance } from "fastify";
import type { Mode } from "../engine/modes.ts";
import { readPhoto } from "./christmas.ts";
import { raceVictories } from "./classRace.ts";
import { cupWeek, describeCup, pastCups, weekStart } from "./cup.ts";
import type { Tx } from "./db.ts";
import { HttpError } from "./errors.ts";
import { readData } from "./items.ts";
import { findPlace, placeName } from "./places.ts";
import { parisToday } from "./race.ts";
import { composeEdition, readAds, readArchives, readFrontPage } from "./press.ts";
import { categoryName } from "./ranks.ts";
import { recipes } from "./recipes.ts";
import { christmasBallPlace, currentSeason } from "./seasons.ts";
import type { School } from "./schools.ts";
import { seeded } from "./seeded.ts";
import { trocPlace } from "./troc.ts";
import type { AsPlayer } from "./asPlayer.ts";

const SCORES_SHOWN = 5;
/** Chaque mode de jeu, sous son nom de l'époque, et le lieu où il se joue. */
const BOARDS: { mode: Mode | null; name: string; place: string | null }[] = [
  { mode: null, name: "Normal", place: null },
  { mode: "ice", name: "Ice Attack", place: "apcol" },
  { mode: "dig", name: "Tais-toi et creuse", place: "jzcata" },
  { mode: "wind", name: "Vents stellaires", place: "skobs" },
  { mode: "mission", name: "Mission", place: "gmclim" },
];
const zooms = readData<{ id: string; title: string; item: string; text: string }[]>("zooms");
/** Les recettes réservées à une quête ou à un événement ne paraissent pas dans le journal. */
const printable = recipes.filter((r) => !r.questOnly && !r.flash && r.id !== "beta");
const pick = <T>(rubric: string, day: string, from: T[]): T => from[seeded(`${rubric}:${day}`).next(from.length)];

async function bestScores(tx: Tx, week: number) {
  // Une quête peut changer la partie : ses scores ne se comparent pas aux autres.
  const { rows } = await tx.query<{ mode: Mode | null; username: string; school: School; score: number }>(
    `SELECT mode, username, school, score FROM (
       SELECT mode, user_id, score, row_number() OVER (PARTITION BY mode ORDER BY score DESC, ended_at) AS position FROM (
         SELECT DISTINCT ON (config->>'mode', user_id) config->>'mode' AS mode, user_id, score, ended_at FROM plays
         WHERE status = 'finished' AND quest IS NULL AND ended_at >= $1::date::timestamp AT TIME ZONE 'Europe/Paris' AND ended_at < $3::date::timestamp AT TIME ZONE 'Europe/Paris'
         ORDER BY config->>'mode', user_id, score DESC, ended_at
       ) AS best
     ) AS ranked JOIN users ON users.id = ranked.user_id JOIN players ON players.user_id = ranked.user_id WHERE position <= $2 ORDER BY position`,
    [weekStart(week), SCORES_SHOWN, weekStart(week + 1)],
  );
  return BOARDS.map(({ mode, name, place }) => ({
    name,
    place: place && findPlace(place).name,
    scores: rows.filter((r) => r.mode === mode).map(({ username, school, score }) => ({ username, school, score })),
  }));
}

/** Nouveautés du royaume, avec les phrases de texts.xml. */
async function readNews(tx: Tx, day: string) {
  const cups = (await pastCups(tx, day)).map((cup) => {
    const won = cup.winners.flatMap((w) => w.school ?? []);
    const most = won.toSorted((a, b) => won.filter((s) => s === b).length - won.filter((s) => s === a).length)[0];
    const others = won.filter((s) => s !== most);
    const results = "Retrouvez tous les résultats et le nouveau lieu tiré au sort dans le [Guildian Express](/journal/coupe) !";
    const text =
      others.length === 0 ? `Cette semaine, **${most} remporte les ${won.length} trophées de la Coupe des écoles !** ${results}`
      : others.length === 1 ? `Cette semaine, **${most}** remporte 2 coupes des écoles et **${others[0]}** empoche la troisième ! ${results}`
      : `${others.map((s) => `**${s}**`).join(", ")} et **${most}** se partagent les trophées de la Coupe des Ecoles cette semaine ! ${results}`;
    return { day: cup.day, title: "Coupe des écoles", text };
  });
  const races = (await raceVictories(tx, day)).map(({ id, name, day }) => ({
    day, title: "Lutte des classes",
    text: `La lutte des classes est terminée, **bravo à [${name.replace(/[[\]*]/g, "")}](/classes/${id})** qui remporte la première place ! Pensez à choisir vos récompenses et rendez-vous dans une semaine pour une nouvelle lutte.`,
  }));
  return [...cups, ...races].sort((a, b) => b.day.localeCompare(a.day));
}

export function registerNews(app: FastifyInstance, asPlayer: AsPlayer) {
  /** Sans jour demandé, le journal d'aujourd'hui. Les anciens numéros gardent leur une et leurs annonces. */
  app.get<{ Querystring: { day?: string } }>("/api/news", { schema: { querystring: { type: "object", properties: { day: { type: "string", format: "date" } } } } }, (request) =>
    asPlayer(request, async (tx, player) => {
      const today = parisToday();
      await composeEdition(tx, today);
      const archives = await readArchives(tx);
      const day = request.query.day ?? today;
      if (!archives.includes(day)) throw new HttpError(404, "Ce numéro du journal n'est pas dans les archives.");
      const recipe = pick("recipe", day, printable);
      return {
        day,
        today: day === today,
        archives,
        news: await readNews(tx, day),
        pastCups: await pastCups(tx, day),
        article: await readFrontPage(tx, day),
        ads: await readAds(tx, day),
        photo: await readPhoto(tx, day),
        balls: day === today && currentSeason() === "xmas" ? placeName(christmasBallPlace(day)) : null,
        cup: await describeCup(tx, player),
        troc: { id: trocPlace(day), name: placeName(trocPlace(day)) },
        boards: await bestScores(tx, cupWeek(new Date(`${day}T12:00:00Z`))),
        zoom: pick("zoom", day, zooms),
        recipe: { name: recipe.name, category: categoryName(recipe.category), description: recipe.description, flavor: recipe.flavor },
      };
    }),
  );
}
