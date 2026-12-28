/** Entrer dans une école, et la quitter. */
import { ofSchool } from "../schoolNames.ts";
import { classOf, closeApplication } from "./classes.ts";
import type { Facts } from "./conditions.ts";
import { cupWeek } from "./cup.ts";
import type { Tx } from "./db.ts";
import { HttpError } from "./errors.ts";
import { readFacts } from "./facts.ts";
import { OPEN_DAYS_PLACE } from "./places.ts";
import { count } from "./counters.ts";
import { requireNoPlay, type Player } from "./player.ts";
import { CHOOSING_SCHOOL } from "./quests.ts";
import { change } from "./wallet.ts";
import {
  changeReputation, ENROLMENT_PLACES, isSchool, leavingCost, leavingLoss, readReputations, reputationRank, SCHOOLS, welcomeReputation, type School,
} from "./schools.ts";

/** Le gardien du donjon s'occupe des départs. */
const LEAVING_PLACE = "kirvie";
/** Quêtes à finir avant les portes ouvertes. */
const BEFORE_SCHOOL = ["grim", "siflex"];

const isNewcomer = (player: Player) => player.school === "gu" && player.schools_left === 0;
/** Vrai si le téléporteur des portes ouvertes accepte ce joueur. */
export const canVisitSchools = (player: Player, facts: Facts) =>
  isNewcomer(player) && player.place_id === OPEN_DAYS_PLACE && BEFORE_SCHOOL.every((q) => facts.quests.has(q));

/** Écoles proposées ici : celle du lieu, ou toutes aux portes ouvertes pour un premier choix. */
export function enrolments(player: Player, facts: Facts) {
  if (player.school !== "gu") return [];
  return (Object.entries(ENROLMENT_PLACES) as [School, string][])
    .filter(([, place]) => place === player.place_id || canVisitSchools(player, facts))
    .map(([id]) => ({
      id,
      name: SCHOOLS[id],
      blocked: reputationRank(facts.reputations[id]) >= 0 ? null : `Il vous faut au moins la réputation « Neutre » auprès ${ofSchool(id)}.`,
    }));
}

export async function joinSchool(tx: Tx, player: Player, school: string): Promise<void> {
  await requireNoPlay(tx, player);
  const offer = enrolments(player, await readFacts(tx, player)).find((e) => e.id === school);
  if (!isSchool(school) || !offer) throw new HttpError(409, "Vous ne pouvez pas vous inscrire à cette école ici.");
  if (offer.blocked) throw new HttpError(409, offer.blocked);
  await tx.query("UPDATE players SET school = $2, place_id = $3 WHERE user_id = $1", [player.user_id, school, ENROLMENT_PLACES[school]]);
  if (isNewcomer(player)) await changeReputation(tx, player.user_id, welcomeReputation(school), `join:${school}`);
  await tx.query("DELETE FROM belongings WHERE user_id = $1 AND item = $2", [player.user_id, CHOOSING_SCHOOL]);
}

/** Départ proposé ici, avec son prix, ou null. */
export const leavingOffer = (player: Player) =>
  player.place_id === LEAVING_PLACE && player.school !== "gu" ? { school: SCHOOLS[player.school], cost: leavingCost(player.schools_left) } : null;

export async function leaveSchool(tx: Tx, player: Player): Promise<void> {
  await requireNoPlay(tx, player);
  const { school, user_id } = player;
  if (school === "gu") throw new HttpError(409, "Vous n'avez pas d'école.");
  if (player.place_id !== LEAVING_PLACE) throw new HttpError(409, "Pour quitter votre école, parlez au gardien du Donjon K.");
  if (await classOf(tx, user_id)) throw new HttpError(409, "Quittez d'abord votre classe.");
  const { rowCount } = await tx.query("SELECT 1 FROM player_quests WHERE user_id = $1", [user_id]);
  if (rowCount) throw new HttpError(409, "Terminez ou abandonnez d'abord vos quêtes en cours.");
  const points = (await readReputations(tx, user_id))[school];
  await closeApplication(tx, player);
  await change(tx, user_id, { gold: -leavingCost(player.schools_left) }, `leave:${school}`);
  await changeReputation(tx, user_id, { [school]: leavingLoss(points) }, `leave:${school}`);
  await tx.query("UPDATE players SET school = 'gu', schools_left = schools_left + 1, left_school_week = $2 WHERE user_id = $1", [user_id, cupWeek()]);
  await tx.query("INSERT INTO belongings (user_id, item) VALUES ($1, 'qitsch') ON CONFLICT DO NOTHING", [user_id]);
  await count(tx, user_id, { schang: 1 });
}

