import type { Reputation, ReputationGain } from "@naturalchimie/common/contract.ts";
import type { Tx } from "./db.ts";
import { sendGift } from "./gifts.ts";
import { LEAVING_LOSS, LOWEST_RANK, RANK_NAMES, SCHOOLS, type School } from "@naturalchimie/common/schoolNames.ts";

export const isSchool = (id: string): id is School => Object.hasOwn(SCHOOLS, id);
const ALL = Object.keys(SCHOOLS) as School[];
/** The four schools, without the Guild. */
export const TRUE_SCHOOLS = ALL.filter((s) => s !== "gu");

/** Each school has an opposing school. The Guild is neutral. */
export const OPPONENTS: Partial<Record<School, School>> = { ap: "gm", gm: "ap", jz: "sk", sk: "jz" };
/** Place where one enrols, according to the enrolment dialogues in the archive. */
export const ENROLMENT_PLACES: Partial<Record<School, string>> = { ap: "apfbg", gm: "gmsch", jz: "jzdoor", sk: "skmedi" };

// Values from Data.hx in the archive.
const REPUTATION_CAPS = [-150, -40, 0, 60, 530, 1870, 6070, 18670];
const WELCOME = { own: 60, neutral: 30, opponent: -40 };
const GAINS = { own: 4, neutral: 3, opponent: 2, lostAtOpponent: -3 };
const LEAVING_COSTS = [900, 2500, 6000];

export type Reputations = Record<School, number>;

/** From -3 (« Paria ») to 5 (« Pistonné »). Zero is « Neutre ». */
export const reputationRank = (points: number) => REPUTATION_CAPS.filter((cap) => points >= cap).length + LOWEST_RANK;
export const rankName = (rank: number) => RANK_NAMES[rank - LOWEST_RANK];

export const reputationList = (reputations: Reputations): (Reputation & { id: School })[] =>
  ALL.map((id) => {
    const rank = reputationRank(reputations[id]);
    const [floor, next] = [REPUTATION_CAPS[rank - LOWEST_RANK - 1] ?? 0, REPUTATION_CAPS[rank - LOWEST_RANK] ?? null];
    /** Distance covered between this rank and the next. */
    const percent = next === null ? 100 : Math.min(100, Math.max(0, Math.floor((100 * (reputations[id] - floor)) / (next - floor))));
    return { id, name: SCHOOLS[id], points: reputations[id], rank, rankName: rankName(rank), next, percent };
  });

/** Schools affected by gains, with the rank they now grant the player. */
export const reputationGains = (reputations: Reputations, gains: Partial<Reputations>): ReputationGain[] =>
  reputationList(reputations).flatMap(({ id, name, rank, rankName, percent }) => (gains[id] ? [{ school: id, name, gained: gains[id], rank, rankName, percent }] : []));

/** Reputation gained or lost after a play in a place held by `place`. */
export function playReputation(school: School, place: School, factor: number): Partial<Reputations> {
  const opponent = OPPONENTS[school];
  const own = place === school && school !== "gu";
  const base = own ? GAINS.own : place === opponent ? GAINS.opponent : GAINS.neutral;
  const gained = Math.trunc(Math.max(place === opponent ? 1 : 2, base * factor));
  return place === opponent ? { [place]: gained, [school]: GAINS.lostAtOpponent } : { [place]: gained };
}

/** First impression made on the five factions when joining one's very first school. */
export const welcomeReputation = (school: School): Partial<Reputations> =>
  Object.fromEntries(
    TRUE_SCHOOLS.map((s) => [s, s === school ? WELCOME.own : s === OPPONENTS[school] ? WELCOME.opponent : WELCOME.neutral]),
  );

export const leavingCost = (schoolsLeft: number) => LEAVING_COSTS[Math.min(schoolsLeft, LEAVING_COSTS.length - 1)];
export const leavingLoss = (points: number) => -Math.floor(Math.max(0, points) * LEAVING_LOSS);

export async function readReputations(tx: Pick<Tx, "query">, userId: number): Promise<Reputations> {
  const { rows } = await tx.query<{ school: School; points: number }>("SELECT school, points FROM reputations WHERE user_id = $1", [userId]);
  return { gu: 0, ap: 0, jz: 0, gm: 0, sk: 0, ...Object.fromEntries(rows.map((r) => [r.school, r.points])) };
}

/** Changes the reputation and logs it, like the other quantities. */
export async function changeReputation(tx: Tx, userId: number, deltas: Partial<Reputations>, cause: string): Promise<void> {
  for (const [school, delta] of Object.entries(deltas)) {
    if (!delta) continue;
    const { rows: [{ points }] } = await tx.query<{ points: number }>(
      `INSERT INTO reputations (user_id, school, points) VALUES ($1, $2, $3)
       ON CONFLICT (user_id, school) DO UPDATE SET points = reputations.points + excluded.points RETURNING points`,
      [userId, school, delta],
    );
    const rank = reputationRank(points);
    if (rank > reputationRank(points - delta)) await sendGift(tx, [userId], `reputation:${school}`, { rank });
    await tx.query("INSERT INTO ledger (user_id, item, delta, cause) VALUES ($1, $2, $3, $4)", [userId, `reputation:${school}`, delta, cause]);
  }
}
