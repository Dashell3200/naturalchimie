/** Joining a school, and leaving it. */
import { ofSchool, schoolName } from "@naturalchimie/common/names.ts";
import { say } from "@naturalchimie/common/text.ts";
import { WELL_PLACE } from "@naturalchimie/common/landmarks.ts";
import type { School } from "@naturalchimie/common/schools.ts";
import { acquire, lose } from "../player/belongings.ts";
import { classOf, closeApplication } from "../classes/classes.ts";
import type { Facts } from "./conditions.ts";
import { cupWeek } from "./cup.ts";
import type { Tx } from "../../core/db.ts";
import { HttpError } from "../../core/errors.ts";
import { readFacts } from "./facts.ts";
import { OPEN_DAYS_PLACE } from "./places.ts";
import { count } from "../player/counters.ts";
import { requireNoPlay, type Player } from "../player/player.ts";
import { CHOOSING_SCHOOL } from "../quests/quests.ts";
import { change } from "../player/wallet.ts";
import { changeReputation, ENROLMENT_PLACES, isSchool, leavingCost, leavingLoss, readReputations, reputationRank, welcomeReputation } from "./schools.ts";

/** The dungeon keeper takes care of departures. */
const LEAVING_PLACE = WELL_PLACE;
/** Quests to finish before the open day. */
const BEFORE_SCHOOL = ["grim", "siflex"];

const isNewcomer = (player: Player) => player.school === "gu" && player.schools_left === 0;
/** True if the open day teleporter accepts this player. */
export const canVisitSchools = (player: Player, facts: Facts) =>
  isNewcomer(player) && player.place_id === OPEN_DAYS_PLACE && BEFORE_SCHOOL.every((q) => facts.quests.has(q));

/** Schools offered here: that of the place, or all of them at the open day for a first choice. */
export function enrolments(player: Player, facts: Facts) {
  if (player.school !== "gu") return [];
  return (Object.entries(ENROLMENT_PLACES) as [School, string][])
    .filter(([, place]) => place === player.place_id || canVisitSchools(player, facts))
    .map(([id]) => ({
      id,
      name: schoolName(id),
      blocked: reputationRank(facts.reputations[id]) >= 0 ? null : say("errors.needsNeutral", { school: ofSchool(id) }),
    }));
}

export async function joinSchool(tx: Tx, player: Player, school: string): Promise<void> {
  await requireNoPlay(tx, player);
  const offer = enrolments(player, await readFacts(tx, player)).find((e) => e.id === school);
  if (!isSchool(school) || !offer) throw new HttpError(409, say("errors.cannotJoin"));
  if (offer.blocked) throw new HttpError(409, offer.blocked);
  await tx.query("UPDATE players SET school = $2, place_id = $3 WHERE user_id = $1", [player.user_id, school, ENROLMENT_PLACES[school]]);
  if (isNewcomer(player)) await changeReputation(tx, player.user_id, welcomeReputation(school), `join:${school}`);
  await lose(tx, player.user_id, CHOOSING_SCHOOL);
}

/** Departure offered here, with its price, or null. */
export const leavingOffer = (player: Player) =>
  player.place_id === LEAVING_PLACE && player.school !== "gu" ? { school: schoolName(player.school), cost: leavingCost(player.schools_left) } : null;

export async function leaveSchool(tx: Tx, player: Player): Promise<void> {
  await requireNoPlay(tx, player);
  const { school, user_id } = player;
  if (school === "gu") throw new HttpError(409, say("errors.noSchoolToLeave"));
  if (player.place_id !== LEAVING_PLACE) throw new HttpError(409, say("errors.leaveAtDungeon"));
  // First, since a class may be accepting it right now: the check then sees the result.
  await closeApplication(tx, player);
  if (await classOf(tx, user_id)) throw new HttpError(409, say("errors.leaveClassFirst"));
  const { rowCount } = await tx.query("SELECT 1 FROM player_quests WHERE user_id = $1", [user_id]);
  if (rowCount) throw new HttpError(409, say("errors.finishQuestsFirst"));
  const points = (await readReputations(tx, user_id))[school];
  await change(tx, user_id, { gold: -leavingCost(player.schools_left) }, `leave:${school}`);
  await changeReputation(tx, user_id, { [school]: leavingLoss(points) }, `leave:${school}`);
  await tx.query("UPDATE players SET school = 'gu', schools_left = schools_left + 1, left_school_week = $2 WHERE user_id = $1", [user_id, cupWeek()]);
  await acquire(tx, user_id, "qitsch");
  await count(tx, user_id, { schang: 1 });
}
