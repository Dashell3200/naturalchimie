/** The Schools' Cup: one place per week, each one's best score, and three trophies. */
import { placeName, schoolName } from "@naturalchimie/common/names.ts";
import { say, type Text } from "@naturalchimie/common/text.ts";
import type { School } from "@naturalchimie/common/schools.ts";
import { CAULDRON_PLACE } from "@naturalchimie/common/landmarks.ts";
import { loseEverywhere } from "../player/belongings.ts";
import { addDays, dayFromNumber, dayNumber, parisDay, parisInstant } from "../../core/calendar.ts";
import { pickWeighted } from "@naturalchimie/common/engine/rng.ts";
import type { Mode } from "@naturalchimie/common/engine/modes.ts";
import type { Tx } from "../../core/db.ts";
import { sendGift } from "../player/gifts.ts";
import type { Player } from "../player/player.ts";
import { findPlace, openPlaces } from "./places.ts";
import { TRUE_SCHOOLS } from "./schools.ts";
import { seeded } from "../../core/random.ts";

// Values from Data.hx and the game's help.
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
/** Title « Top Ten de son école ». */
const SCHOOL_TOP = 10;
/** Counters of the week's leaders, for each game mode. */
const WEEK_COUNTERS: Record<Mode | "normal", string> = { normal: "wdflt", ice: "wice", dig: "wdig", wind: "wwind", mission: "wmiss" };

const TROPHIES = {
  average: { name: say("events.trophy.average.name"), rule: say("events.trophy.average.rule"), perk: say("events.trophy.average.perk", { n: ENERGY_BONUS }) },
  best: { name: say("events.trophy.best.name"), rule: say("events.trophy.best.rule", { n: BEST_COUNT }), perk: say("events.trophy.best.perk", { percent: percent(REPUTATION_BONUS - 1) }) },
  total: { name: say("events.trophy.total.name"), rule: say("events.trophy.total.rule"), perk: say("events.trophy.total.perk", { percent: percent(1 - PRICE_FACTOR) }) },
};
type Trophy = keyof typeof TROPHIES;
const TROPHY_IDS = Object.keys(TROPHIES) as Trophy[];
type Winners = Partial<Record<Trophy, School>>;

/** A week runs from Monday to Sunday, Paris time, as the cup commissioner and the original newspaper say. */
const FIRST_MONDAY = 4; // January 5, 1970
export const cupWeek = (day = parisDay()) => Math.floor((dayNumber(day) - FIRST_MONDAY) / 7);
/** First day of a week, like « 2026-12-20 ». */
export const weekStart = (week: number) => dayFromNumber(week * 7 + FIRST_MONDAY);

const candidates = openPlaces.filter((p) => PLACE_WEIGHTS[p.event] && p.id !== CAULDRON_PLACE);
export const cupPlace = (week = cupWeek()) => candidates[pickWeighted(seeded(`cup:${week}`), candidates.map((p) => PLACE_WEIGHTS[p.event]))].id;

/** Why this player does not take part in the cup this week, or null. */
function cupBlocker(player: Player): Text | null {
  if (player.school === "gu") return say("errors.cupSchool");
  if (player.grade < CUP_GRADE) return say("errors.cupGrade", { grade: CUP_GRADE });
  return player.left_school_week === cupWeek() ? say("errors.cupLeftSchool") : null;
}
/** A quest in progress on site changes the play: it does not count for the cup. */
export const isCupPlay = (player: Player, hasQuest: boolean) => !hasQuest && player.place_id === cupPlace() && cupBlocker(player) === null;

/** This player could take part in this week's cup, and has not done so yet. */
export const missedCup = async (tx: Tx, player: Player): Promise<boolean> =>
  cupBlocker(player) === null &&
  !(await tx.query("SELECT 1 FROM plays WHERE user_id = $1 AND cup_week = $2 AND status = 'finished' LIMIT 1", [player.user_id, cupWeek()])).rowCount;

/** Points of each school at the end of each day of the week, for the newspaper's chart. */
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
    // The best score stays with the school it was made for.
    `SELECT * FROM (
       SELECT DISTINCT ON (user_id) user_id, username, cup_school AS school, score, ended_at FROM plays JOIN users u ON u.id = user_id
       WHERE cup_week = $1 AND status = 'finished' ORDER BY user_id, score DESC, ended_at
     ) AS best ORDER BY score DESC, ended_at`,
    [week],
  )).rows;

const sum = (scores: Score[]) => scores.reduce((total, s) => total + s.score, 0);
/** Points of each school in the three rankings. */
const standings = (scores: Score[]) =>
  TRUE_SCHOOLS.map((school) => {
    const own = scores.filter((s) => s.school === school);
    return { school, players: own.length, average: own.length ? Math.round(sum(own) / own.length) : 0, best: sum(own.slice(0, BEST_COUNT)), total: sum(own) };
  });

/** First of each mode during a week. A quest play does not count. */
const bestOfWeek = async (tx: Tx, week: number) =>
  (await tx.query<{ user_id: number; mode: Mode | null }>(
    `SELECT DISTINCT ON (config->>'mode') config->>'mode' AS mode, user_id FROM plays
     WHERE status = 'finished' AND quest IS NULL AND score > 0
       AND ended_at >= $1 AND ended_at < $2
     ORDER BY config->>'mode', score DESC, ended_at`,
    [parisInstant(weekStart(week)), parisInstant(weekStart(week + 1))],
  )).rows;

/** Awards the trophies of finished weeks, only once. */
async function settleCup(tx: Tx): Promise<void> {
  const last = cupWeek() - 1;
  const isSettled = async () => (await tx.query("SELECT 1 FROM cups WHERE week = $1", [last])).rowCount;
  if (await isSettled()) return;
  await tx.query("SELECT pg_advisory_xact_lock(727276)");
  if (await isSettled()) return;
  // A week without any visit was not counted in time.
  const { rows } = await tx.query<{ week: number }>(
    "SELECT week FROM (SELECT DISTINCT cup_week AS week FROM plays WHERE cup_week < $1 UNION SELECT $1) AS weeks WHERE week NOT IN (SELECT week FROM cups) ORDER BY week",
    [last],
  );
  // Chouettex will be able to nudge the absentees again.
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
/** Advantages this player enjoys thanks to last week's cup. */
export async function cupPerks(tx: Tx, { school, grade }: Pick<Player, "school" | "grade">): Promise<Set<Trophy>> {
  if (school === "gu" || grade < CUP_GRADE) return new Set();
  const winners = await readWinners(tx);
  return new Set(TROPHY_IDS.filter((t) => winners[t] === school));
}

/** Results of the latest weeks, from the most recent to the oldest. */
export async function pastCups(tx: Tx, before: string) {
  await settleCup(tx);
  const { rows } = await tx.query<{ week: number; place_id: string; winners: Winners }>("SELECT * FROM cups WHERE week = ANY($1) AND winners <> '{}' ORDER BY week DESC", [
    Array.from({ length: OLD_WEEKS }, (_, i) => cupWeek(before) - 1 - i),
  ]);
  return rows.map(({ week, place_id, winners }) => ({
    /** Results day, a Monday. */
    day: weekStart(week + 1),
    place: placeName(place_id),
    winners: TROPHY_IDS.map((id) => ({ trophy: TROPHIES[id].name, school: winners[id] ?? null })),
  }));
}

/** The cup as the newspaper shows it. */
export async function describeCup(tx: Tx, player: Player) {
  const week = cupWeek();
  const winners = await readWinners(tx);
  const scores = await readScores(tx, week);
  const points = standings(scores);
  const days = await readDays(tx, week);
  return {
    days: TROPHY_IDS.map((id) => TRUE_SCHOOLS.map((school) => ({ school, points: days.map((points) => points.find((p) => p.school === school)![id]) }))),
    place: { id: cupPlace(week), name: placeName(cupPlace(week)), position: findPlace(cupPlace(week)).position },
    /** Last day, a Sunday. */
    until: addDays(weekStart(week), 6),
    blocked: cupBlocker(player),
    mine: scores.find((s) => s.user_id === player.user_id)?.score ?? null,
    trophies: TROPHY_IDS.map((id) => ({
      id,
      ...TROPHIES[id],
      holder: winners[id] ? schoolName(winners[id]) : null,
      schools: points.toSorted((a, b) => b[id] - a[id]).map((p) => ({ school: p.school, name: schoolName(p.school), points: p[id] })),
    })),
    top: scores.slice(0, TOP_SHOWN).map(({ username, school, score }) => ({ username, school, score })),
  };
}
