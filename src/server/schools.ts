import type { Tx } from "./db.ts";
import { SCHOOLS, type School } from "../schoolNames.ts";

export { SCHOOLS, type School };
export const isSchool = (id: string): id is School => Object.hasOwn(SCHOOLS, id);
const ALL = Object.keys(SCHOOLS) as School[];
/** Les quatre écoles, sans la Guilde. */
export const TRUE_SCHOOLS = ALL.filter((s) => s !== "gu");

/** Chaque école a une école adverse. La Guilde est neutre. */
export const OPPONENTS: Partial<Record<School, School>> = { ap: "gm", gm: "ap", jz: "sk", sk: "jz" };
/** Lieu où l'on s'inscrit, d'après les dialogues d'inscription de l'archive. */
export const ENROLMENT_PLACES: Partial<Record<School, string>> = { ap: "apfbg", gm: "gmsch", jz: "jzdoor", sk: "skmedi" };

// Valeurs de Data.hx dans l'archive.
const REPUTATION_CAPS = [-150, -40, 0, 60, 530, 1870, 6070, 18670];
const LOWEST_RANK = -3;
const RANK_NAMES = ["Paria", "Ignoré", "Condescendant", "Neutre", "Bien disposé", "On se rappelle", "A bras ouverts", "Chouchou", "Pistonné"];
const WELCOME = { own: 60, neutral: 30, opponent: -40 };
const GAINS = { own: 4, neutral: 3, opponent: 2, lostAtOpponent: -3 };
const LEAVING_COSTS = [900, 2500, 6000];
/** Part de réputation perdue en quittant son école, d'après l'aide du jeu. */
const LEAVING_LOSS = 0.15;

export type Reputations = Record<School, number>;

/** De -3 (« Paria ») à 5 (« Pistonné »). Zéro est « Neutre ». */
export const reputationRank = (points: number) => REPUTATION_CAPS.filter((cap) => points >= cap).length + LOWEST_RANK;
export const rankName = (rank: number) => RANK_NAMES[rank - LOWEST_RANK];

export const reputationList = (reputations: Reputations) =>
  ALL.map((id) => {
    const rank = reputationRank(reputations[id]);
    const [floor, next] = [REPUTATION_CAPS[rank - LOWEST_RANK - 1] ?? 0, REPUTATION_CAPS[rank - LOWEST_RANK] ?? null];
    /** Chemin parcouru entre ce rang et le suivant. */
    const percent = next === null ? 100 : Math.min(100, Math.max(0, Math.floor((100 * (reputations[id] - floor)) / (next - floor))));
    return { id, name: SCHOOLS[id], points: reputations[id], rank, rankName: rankName(rank), next, percent };
  });

/** Écoles touchées par des gains, avec le rang qu'elles accordent désormais au joueur. */
export const reputationGains = (reputations: Reputations, gains: Partial<Reputations>) =>
  reputationList(reputations).flatMap(({ id, name, rank, rankName, percent }) => (gains[id] ? [{ school: id, name, gained: gains[id], rank, rankName, percent }] : []));
export type ReputationGain = ReturnType<typeof reputationGains>[number];

/** Réputation gagnée ou perdue après une partie dans un lieu tenu par `place`. */
export function playReputation(school: School, place: School, factor: number): Partial<Reputations> {
  const opponent = OPPONENTS[school];
  const own = place === school && school !== "gu";
  const base = own ? GAINS.own : place === opponent ? GAINS.opponent : GAINS.neutral;
  const gained = Math.trunc(Math.max(place === opponent ? 1 : 2, base * factor));
  return place === opponent ? { [place]: gained, [school]: GAINS.lostAtOpponent } : { [place]: gained };
}

/** Première impression faite aux cinq factions en rejoignant sa toute première école. */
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

/** Modifie la réputation et l'inscrit au journal, comme les autres quantités. */
export async function changeReputation(tx: Tx, userId: number, deltas: Partial<Reputations>, cause: string): Promise<void> {
  for (const [school, delta] of Object.entries(deltas)) {
    if (!delta) continue;
    const { rows: [{ points }] } = await tx.query<{ points: number }>(
      `INSERT INTO reputations (user_id, school, points) VALUES ($1, $2, $3)
       ON CONFLICT (user_id, school) DO UPDATE SET points = reputations.points + excluded.points RETURNING points`,
      [userId, school, delta],
    );
    const rank = reputationRank(points);
    if (rank > reputationRank(points - delta)) await tx.query("INSERT INTO gifts (user_id, cause, gift) VALUES ($1, $2, $3)", [userId, `reputation:${school}`, { rank }]);
    await tx.query("INSERT INTO ledger (user_id, item, delta, cause) VALUES ($1, $2, $3, $4)", [userId, `reputation:${school}`, delta, cause]);
  }
}
