/** La Coupe des écoles : un lieu par semaine, le meilleur score de chacun, et trois trophées. */
import { SCHOOLS, type School } from "../schoolNames.ts";
import { CAULDRON_PLACE } from "../landmarks.ts";
import { loseEverywhere } from "./belongings.ts";
import { addDays, dayFromNumber, dayNumber, parisDay, parisInstant } from "./calendar.ts";
import { pickWeighted } from "../engine/rng.ts";
import type { Mode } from "../engine/modes.ts";
import type { Tx } from "./db.ts";
import { sendGift } from "./gifts.ts";
import type { Player } from "./player.ts";
import { findPlace, openPlaces, placeName } from "./places.ts";
import { TRUE_SCHOOLS } from "./schools.ts";
import { seeded } from "./random.ts";

// Valeurs de Data.hx et de l'aide du jeu.
const CUP_GRADE = 4;
const PLACE_WEIGHTS: Record<number, number> = { 1: 12, 2: 5 };
const BEST_COUNT = 5;
const REPUTATION_WON = [30, 20, 10, 5, 3, 3, 2, 2, 2, 2, 2, 2, 2];
export const REPUTATION_BONUS = 1.3;
export const PRICE_FACTOR = 0.85;
export const ENERGY_BONUS = 1;
const percent = (part: number) => `${Math.round(part * 100)} %`;
const TOP_SHOWN = 10;
/** Data.OLD_CUP_WEEKS. */
const OLD_WEEKS = 8;
/** Titre « Top Ten de son école ». */
const SCHOOL_TOP = 10;
/** Compteurs des premiers de la semaine, pour chaque mode de jeu. */
const WEEK_COUNTERS: Record<Mode | "normal", string> = { normal: "wdflt", ice: "wice", dig: "wdig", wind: "wwind", mission: "wmiss" };

const TROPHIES = {
  average: { name: "Coupe des écoles", rule: "Meilleur score moyen", perk: `${ENERGY_BONUS} point de déplacement de plus` },
  best: { name: "Coupe des supers balèzes", rule: `Somme des ${BEST_COUNT} meilleurs scores`, perk: `${percent(REPUTATION_BONUS - 1)} de réputation en plus à chaque partie` },
  total: { name: "Coupe des gros tas de points", rule: "Somme de tous les scores", perk: `${percent(1 - PRICE_FACTOR)} de réduction dans les boutiques` },
};
type Trophy = keyof typeof TROPHIES;
const TROPHY_IDS = Object.keys(TROPHIES) as Trophy[];
type Winners = Partial<Record<Trophy, School>>;

/** Une semaine va du lundi au dimanche, heure de Paris, comme le disent le commissaire de la coupe et le journal d'origine. */
const FIRST_MONDAY = 4; // le 5 janvier 1970
export const cupWeek = (day = parisDay()) => Math.floor((dayNumber(day) - FIRST_MONDAY) / 7);
/** Premier jour d'une semaine, comme « 2026-12-20 ». */
export const weekStart = (week: number) => dayFromNumber(week * 7 + FIRST_MONDAY);

const candidates = openPlaces.filter((p) => PLACE_WEIGHTS[p.event] && p.id !== CAULDRON_PLACE);
export const cupPlace = (week = cupWeek()) => candidates[pickWeighted(seeded(`cup:${week}`), candidates.map((p) => PLACE_WEIGHTS[p.event]))].id;

/** Pourquoi ce joueur ne participe pas à la coupe cette semaine, ou null. */
function cupBlocker(player: Player): string | null {
  if (player.school === "gu") return "Rejoignez une école pour participer à la coupe.";
  if (player.grade < CUP_GRADE) return `La coupe est ouverte à partir du niveau ${CUP_GRADE}.`;
  return player.left_school_week === cupWeek() ? "Vous avez quitté votre école cette semaine : vous jouerez pour la nouvelle dès lundi." : null;
}
/** Une quête en cours sur place change la partie : elle ne compte pas pour la coupe. */
export const isCupPlay = (player: Player, hasQuest: boolean) => !hasQuest && player.place_id === cupPlace() && cupBlocker(player) === null;

/** Ce joueur pourrait participer à la coupe de la semaine, et ne l'a pas encore fait. */
export const missedCup = async (tx: Tx, player: Player): Promise<boolean> =>
  cupBlocker(player) === null &&
  !(await tx.query("SELECT 1 FROM plays WHERE user_id = $1 AND cup_week = $2 AND status = 'finished' LIMIT 1", [player.user_id, cupWeek()])).rowCount;

/** Points de chaque école à la fin de chaque jour de la semaine, pour le graphique du journal. */
async function readDays(tx: Tx, week: number) {
  const elapsed = dayNumber(parisDay()) - FIRST_MONDAY - week * 7;
  const days = Array.from({ length: elapsed + 1 }, (_, i) => i);
  // `day` counts the days already begun when the play ended.
  const { rows } = await tx.query<Score & { day: number }>(
    `SELECT user_id, cup_school AS school, max(score) AS score, width_bucket(ended_at, $2::timestamptz[]) AS day FROM plays
     WHERE cup_week = $1 AND status = 'finished' GROUP BY user_id, cup_school, day`,
    [week, days.map((i) => parisInstant(addDays(weekStart(week), i)))],
  );
  return days.map((i) => {
    const best = new Map<number, Score>();
    for (const row of rows) if (row.day <= i + 1 && row.score > (best.get(row.user_id)?.score ?? -1)) best.set(row.user_id, row);
    return standings([...best.values()].sort((a, b) => b.score - a.score));
  });
}

type Score = { user_id: number; username: string; school: School; score: number };
const readScores = async (tx: Tx, week: number): Promise<Score[]> =>
  (await tx.query<Score>(
    // Le meilleur score reste à l'école pour laquelle il a été fait.
    `SELECT * FROM (
       SELECT DISTINCT ON (user_id) user_id, username, cup_school AS school, score, ended_at FROM plays JOIN users u ON u.id = user_id
       WHERE cup_week = $1 AND status = 'finished' ORDER BY user_id, score DESC, ended_at
     ) AS best ORDER BY score DESC, ended_at`,
    [week],
  )).rows;

const sum = (scores: Score[]) => scores.reduce((total, s) => total + s.score, 0);
/** Points de chaque école dans les trois classements. */
const standings = (scores: Score[]) =>
  TRUE_SCHOOLS.map((school) => {
    const own = scores.filter((s) => s.school === school);
    return { school, players: own.length, average: own.length ? Math.round(sum(own) / own.length) : 0, best: sum(own.slice(0, BEST_COUNT)), total: sum(own) };
  });

/** Premier de chaque mode pendant une semaine. Une partie de quête ne compte pas. */
const bestOfWeek = async (tx: Tx, week: number) =>
  (await tx.query<{ user_id: number; mode: Mode | null }>(
    `SELECT DISTINCT ON (config->>'mode') config->>'mode' AS mode, user_id FROM plays
     WHERE status = 'finished' AND quest IS NULL AND score > 0
       AND ended_at >= $1 AND ended_at < $2
     ORDER BY config->>'mode', score DESC, ended_at`,
    [parisInstant(weekStart(week)), parisInstant(weekStart(week + 1))],
  )).rows;

/** Attribue les trophées des semaines finies, une seule fois. */
async function settleCup(tx: Tx): Promise<void> {
  const last = cupWeek() - 1;
  const isSettled = async () => (await tx.query("SELECT 1 FROM cups WHERE week = $1", [last])).rowCount;
  if (await isSettled()) return;
  await tx.query("SELECT pg_advisory_xact_lock(727276)");
  if (await isSettled()) return;
  // Une semaine sans visite n'a pas été comptée à temps.
  const { rows } = await tx.query<{ week: number }>(
    "SELECT week FROM (SELECT DISTINCT cup_week AS week FROM plays WHERE cup_week < $1 UNION SELECT $1) AS weeks WHERE week NOT IN (SELECT week FROM cups) ORDER BY week",
    [last],
  );
  // Chouettex pourra de nouveau relancer les absents.
  await loseEverywhere(tx, "cupmp");
  for (const { week } of rows) {
    const scores = await readScores(tx, week);
    const points = standings(scores);
    const winners: Winners = {};
    for (const trophy of TROPHY_IDS) {
      const [first] = points.toSorted((a, b) => b[trophy] - a[trophy]);
      if (first[trophy] > 0) winners[trophy] = first.school;
    }
    await tx.query("INSERT INTO cups (week, place_id, winners) VALUES ($1, $2, $3)", [week, cupPlace(week), winners]);
    if (scores[0]) await sendGift(tx, [scores[0].user_id], "count:cup", { counts: { cbest: 1 } });
    for (const school of TRUE_SCHOOLS) await sendGift(tx, scores.filter((s) => s.school === school).slice(0, SCHOOL_TOP).map((s) => s.user_id), "count:cup", { counts: { cten: 1 } });
    for (const { user_id, mode } of await bestOfWeek(tx, week)) await sendGift(tx, [user_id], "count:week", { counts: { [WEEK_COUNTERS[mode ?? "normal"]]: 1 } });
    for (const [i, reputation] of REPUTATION_WON.entries()) {
      const s = scores.at(i);
      if (s) await sendGift(tx, [s.user_id], `cup:${week}`, { reputation: { [s.school]: reputation } });
    }
  }
}

const readWinners = async (tx: Tx): Promise<Winners> => {
  await settleCup(tx);
  return (await tx.query<{ winners: Winners }>("SELECT winners FROM cups WHERE week = $1", [cupWeek() - 1])).rows[0].winners;
};
/** Avantages dont profite ce joueur grâce à la coupe de la semaine dernière. */
export async function cupPerks(tx: Tx, { school, grade }: Pick<Player, "school" | "grade">): Promise<Set<Trophy>> {
  if (school === "gu" || grade < CUP_GRADE) return new Set();
  const winners = await readWinners(tx);
  return new Set(TROPHY_IDS.filter((t) => winners[t] === school));
}

/** Résultats des dernières semaines, de la plus récente à la plus ancienne. */
export async function pastCups(tx: Tx, before: string) {
  await settleCup(tx);
  const { rows } = await tx.query<{ week: number; place_id: string; winners: Winners }>("SELECT * FROM cups WHERE week = ANY($1) AND winners <> '{}' ORDER BY week DESC", [
    Array.from({ length: OLD_WEEKS }, (_, i) => cupWeek(before) - 1 - i),
  ]);
  return rows.map(({ week, place_id, winners }) => ({
    /** Jour des résultats, un lundi. */
    day: weekStart(week + 1),
    place: placeName(place_id),
    winners: TROPHY_IDS.map((id) => ({ trophy: TROPHIES[id].name, school: winners[id] ? SCHOOLS[winners[id]] : null })),
  }));
}

/** La coupe telle que le journal la montre. */
export async function describeCup(tx: Tx, player: Player) {
  const week = cupWeek();
  const winners = await readWinners(tx);
  const scores = await readScores(tx, week);
  const points = standings(scores);
  const days = await readDays(tx, week);
  return {
    days: TROPHY_IDS.map((id) => TRUE_SCHOOLS.map((school) => ({ school, points: days.map((points) => points.find((p) => p.school === school)![id]) }))),
    place: { id: cupPlace(week), name: placeName(cupPlace(week)), position: findPlace(cupPlace(week)).position },
    /** Dernier jour, un dimanche. */
    until: addDays(weekStart(week), 6),
    blocked: cupBlocker(player),
    mine: scores.find((s) => s.user_id === player.user_id)?.score ?? null,
    trophies: TROPHY_IDS.map((id) => ({
      id,
      ...TROPHIES[id],
      holder: winners[id] ? SCHOOLS[winners[id]] : null,
      schools: points.toSorted((a, b) => b[id] - a[id]).map((p) => ({ school: p.school, name: SCHOOLS[p.school], points: p[id] })),
    })),
    top: scores.slice(0, TOP_SHOWN).map(({ username, school, score }) => ({ username, school, score })),
  };
}
