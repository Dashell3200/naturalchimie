/** La lutte des classes : objectifs, savoirs, jokers, rouages, classement et récompenses. */
import { randomInt } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { MIN_MEMBERS, hasRight, type Right } from "../classRights.ts";
import { findMember, findOwnClass, log, ownClass, readMembers, type Member, type SchoolClass } from "./classes.ts";
import type { Tx } from "./db.ts";
import { HttpError } from "./errors.ts";
import type { AsPlayer } from "./asPlayer.ts";
import { count } from "./counters.ts";
import { sendGift, type Gift } from "./gifts.ts";
import { goTo, requireNoPlay, type Player } from "./player.ts";
import type { Quantities } from "../quantities.ts";
import { change, readInventory } from "./wallet.ts";
import { itemInfo, itemName } from "./items.ts";
import { knownRecipes } from "./progress.ts";
import { parisToday, raceAt, raceStart, parisDate, raceEnd } from "./race.ts";
import {
  acceptsPayment, contribute, describeKnowledge, drawObjective, EXTRA_WHEELS, gradeWon, isAccepted, isComplete, JOKER_COST_PER_MEMBER, knowledgeBlocker, knowledgeById,
  LINES, maxSteps, powerOf, rankOfElement, reachedRewards, SCHOOL_POINTS_PER_MEMBER, spyOn, treeOf, wheelRewards, type Learned, type Need, type WheelReward,
} from "./raceRules.ts";
import { pickIndex, recipeById, recipes } from "./recipes.ts";
import { changeReputation, readReputations, SCHOOLS, TRUE_SCHOOLS, type School } from "./schools.ts";

/** Le puits hermétique est au Donjon K. */
const WELL = "kirvie";
const DAY_MS = 24 * 60 * 60 * 1000;
const ONLY_IN_TEAM = "Il faut au moins 5 membres pour participer à la lutte des classes.";
const DOUBLERS = { play: "Sct(actpl)", brew: "Sct(actrec)" };

type Used = {
  /** Nombre d'objectifs accomplis quand l'action a servi : elle revient à l'objectif suivant. */
  actions?: Record<string, number>;
  teleports?: { day: string; count: number };
  towardsWheel?: number;
};
type RaceRow = {
  class_id: number; season: number; school: School; level: number; needs: Need[]; objective_since: Date; last_completed_at: Date | null; school_points: number;
  wheels: number; knowledge_points: number; knowledge_earned: number; knowledge: Record<string, number>; spied: string | null; jokers: number; jokers_bought: number;
  used: Used; rank: number | null;
};
const learnedIn = (row: RaceRow): Learned => ({ points: row.knowledge, spied: row.spied });

const findRow = async (tx: Tx, classId: number, season: number): Promise<RaceRow | undefined> =>
  (await tx.query<RaceRow>("SELECT * FROM class_races WHERE class_id = $1 AND season = $2", [classId, season])).rows[0];

const save = (tx: Tx, r: RaceRow) =>
  tx.query(
    `UPDATE class_races SET level = $3, needs = $4, objective_since = $5, last_completed_at = $6, school_points = $7, wheels = $8, knowledge_points = $9,
       knowledge_earned = $10, knowledge = $11, spied = $12, jokers = $13, jokers_bought = $14, used = $15 WHERE class_id = $1 AND season = $2`,
    [
      r.class_id, r.season, r.level, JSON.stringify(r.needs), r.objective_since, r.last_completed_at, r.school_points, r.wheels, r.knowledge_points,
      r.knowledge_earned, r.knowledge, r.spied, r.jokers, r.jokers_bought, r.used,
    ],
  );

const addItem = (tx: Tx, classId: number, item: string, quantity: number) =>
  tx.query(
    `INSERT INTO class_items (class_id, item, quantity) VALUES ($1, $2, $3)
     ON CONFLICT (class_id, item) DO UPDATE SET quantity = class_items.quantity + excluded.quantity`,
    [classId, item, quantity],
  );
async function takeItem(tx: Tx, classId: number, item: string) {
  const { rowCount } = await tx.query("UPDATE class_items SET quantity = quantity - 1 WHERE class_id = $1 AND item = $2 AND quantity > 0", [classId, item]);
  if (!rowCount) throw new HttpError(409, "Cet objet n'est plus dans le coffre de la classe.");
}
const readItems = async (tx: Tx, classId: number): Promise<Quantities> =>
  Object.fromEntries((await tx.query<{ item: string; quantity: number }>("SELECT item, quantity FROM class_items WHERE class_id = $1 AND quantity > 0 ORDER BY item", [classId])).rows.map((r) => [r.item, r.quantity]));

/** Les recettes attendent dans le coffre sous la forme « Recipe(id) ». */
const recipeIn = (item: string) => /^Recipe\((\w+)\)$/.exec(item)?.[1];
const chestItemName = (item: string) => {
  const recipe = recipeIn(item);
  return recipe ? `Recette : ${recipeById.get(recipe)!.name}` : itemName(item);
};

/** Remet un cadeau à chacun de ces membres, à leur prochaine visite. */
const offer = (tx: Tx, members: Member[], cause: string, gift: Gift) => sendGift(tx, members.map((m) => m.user_id), cause, gift);

// --- Fin d'une lutte ---

const lastEnded = () => {
  const { season, running } = raceAt();
  return running ? season - 1 : season;
};

type SchoolScore = { school: School; points: number; rank: number };
async function schoolScores(tx: Tx, season: number): Promise<SchoolScore[]> {
  const { rows } = await tx.query<{ school: School; points: number }>("SELECT school, sum(school_points) AS points FROM class_races WHERE season = $1 GROUP BY school", [season]);
  const scores = TRUE_SCHOOLS.map((school) => ({ school, points: Number(rows.find((r) => r.school === school)?.points ?? 0) }));
  // Une école sans aucun point reste dernière, même quand les autres n'en ont pas non plus.
  return scores
    .map((s) => ({ ...s, rank: s.points === 0 ? scores.length : 1 + scores.filter((o) => o.points > s.points).length }))
    .sort((a, b) => a.rank - b.rank);
}

const RANKING = "level DESC, last_completed_at, class_id";

/** Compte les luttes finies, une seule fois chacune. À appeler avant de verrouiller une classe. */
export async function settleRaces(tx: Tx): Promise<void> {
  const pending = async () =>
    (await tx.query<{ season: number }>("SELECT DISTINCT season FROM class_races WHERE season <= $1 AND season NOT IN (SELECT season FROM races) ORDER BY season", [lastEnded()])).rows;
  if ((await pending()).length === 0) return;
  await tx.query("SELECT pg_advisory_xact_lock(727275)");
  for (const { season } of await pending()) {
    const schools = await schoolScores(tx, season);
    const { rows } = await tx.query<RaceRow>(`SELECT * FROM class_races WHERE season = $1 ORDER BY ${RANKING}`, [season]);
    let rank = 0;
    for (const row of rows) {
      const learned = learnedIn(row);
      const finished = row.level > 0 ? ++rank : null;
      const bonus = finished ? EXTRA_WHEELS[finished - 1] ?? 0 : 0;
      row.wheels += bonus;
      const perJoker = powerOf(learned, "corrup");
      if (perJoker) {
        row.wheels += row.jokers * perJoker;
        row.jokers = 0;
      }
      const slice = powerOf(learned, "secret");
      if (slice) row.wheels += Math.floor(row.wheels / slice);
      await save(tx, row);
      await tx.query("UPDATE class_races SET rank = $3 WHERE class_id = $1 AND season = $2", [row.class_id, season, finished]);
      await tx.query("DELETE FROM class_items WHERE class_id = $1 AND item = ANY($2)", [row.class_id, Object.values(DOUBLERS)]);
      if (!finished) continue;
      await tx.query("UPDATE classes SET grade = grade + $2, victories = victories + $3 WHERE id = $1", [row.class_id, gradeWon(finished), finished === 1 ? 1 : 0]);
      const members = await tx.query<{ user_id: number }>("SELECT user_id FROM class_members WHERE class_id = $1 AND joined_at < $2", [row.class_id, raceStart(season + 1)]);
      await sendGift(tx, members.rows.map((m) => m.user_id), "count:race", { counts: { [`rs${row.school}`]: 1, ...(finished === 1 && { rbestc: 1 }) } });
      await log(tx, row.class_id, null, "ranked", { details: { rank: finished, wheels: bonus } });
    }
    await tx.query("INSERT INTO races (season, school_ranks) VALUES ($1, $2)", [season, Object.fromEntries(schools.map((s) => [s.school, s.rank]))]);
  }
}

/** Classes victorieuses des dernières luttes, avec le jour de leur victoire. */
export async function raceVictories(tx: Tx, before: string) {
  await settleRaces(tx);
  const { rows } = await tx.query<{ id: number; name: string; season: number }>("SELECT id, name, season FROM class_races JOIN classes ON id = class_id WHERE rank = 1 ORDER BY season DESC LIMIT 5");
  return rows.map(({ id, name, season }) => ({ id, name, day: parisDate.format(raceEnd(season)) })).filter((v) => v.day <= before);
}

// --- Lutte en cours ---

type State = { schoolClass: SchoolClass; members: Member[]; row: RaceRow };

/** Classe du joueur, verrouillée, et sa lutte. La première visite pendant une lutte donne le premier objectif. */
async function openRace(tx: Tx, player: Player, right?: Right): Promise<{ schoolClass: SchoolClass; members: Member[]; row: RaceRow | undefined }> {
  await settleRaces(tx);
  const schoolClass = await ownClass(tx, player, right);
  const members = await readMembers(tx, schoolClass.id);
  const { season, running } = raceAt();
  let row = await findRow(tx, schoolClass.id, season);
  if (!row && running && members.length >= MIN_MEMBERS) {
    const { needs } = drawObjective({ level: 1, members: members.length, school: schoolClass.school, learned: { points: {}, spied: null } }, randomInt);
    // Un joker inutilisé sert encore à la lutte suivante, mais un seul.
    await tx.query(
      `INSERT INTO class_races (class_id, season, school, needs, objective_since, jokers)
       VALUES ($1, $2, $3, $4, $5, least(1, coalesce((SELECT jokers FROM class_races WHERE class_id = $1 ORDER BY season DESC LIMIT 1), 0)))`,
      [schoolClass.id, season, schoolClass.school, JSON.stringify(needs), new Date()],
    );
    row = await findRow(tx, schoolClass.id, season);
  }
  return { schoolClass, members, row };
}

async function running(tx: Tx, player: Player, right?: Right): Promise<State> {
  const { schoolClass, members, row } = await openRace(tx, player, right);
  if (!raceAt().running) throw new HttpError(409, "Il n'y a pas de lutte des classes en cours.");
  if (!row || members.length < MIN_MEMBERS) throw new HttpError(409, ONLY_IN_TEAM);
  return { schoolClass, members, row };
}

/** Savoirs dont profite un joueur en dehors des pages de sa classe, ou null. */
async function activePowers(tx: Tx, player: Player) {
  if (!raceAt().running) return null;
  const own = await findOwnClass(tx, player);
  const row = own && (await findRow(tx, own.schoolClass.id, raceAt().season));
  if (!row || (await readMembers(tx, own.schoolClass.id)).length < MIN_MEMBERS) return null;
  return { row, learned: learnedIn(row) };
}

const HUNDRED = 100;
/** « Concentration » : un élément de plus à la fin d'une partie, avec un peu de chance. */
export async function extraElement(tx: Tx, player: Player): Promise<number> {
  const powers = await activePowers(tx, player);
  return powers && randomInt(HUNDRED) < powerOf(powers.learned, "focus") ? 1 : 0;
}
const GOLDEN_COUNTS = [55, 35, 10];
/** « Aurificateur amélioré » : battre son score donne de un à trois éléments que la classe cherche, parmi ceux débloqués pendant la partie. */
export async function goldenElements(tx: Tx, player: Player, unlocked: number[]): Promise<Quantities> {
  const powers = await activePowers(tx, player);
  if (!powers || !powerOf(powers.learned, "score")) return {};
  const wanted = powers.row.needs.map((n) => ({ ...n })).filter((n) => unlocked.some((id) => n.item === `Elt(${id})`) && n.quantity > n.given);
  const total = wanted.reduce((sum, n) => sum + n.quantity - n.given, 0);
  const items: Quantities = {};
  for (let left = total > 3 ? pickIndex(GOLDEN_COUNTS) + 1 : Math.min(1, total); left > 0; left--) {
    const need = wanted[pickIndex(wanted.map((n) => n.quantity - n.given))];
    need.given++;
    items[need.item] = (items[need.item] ?? 0) + 1;
  }
  return items;
}
/** « Grumeaux alchimiques » : rend parfois un des éléments les plus rares d'une recette. */
export async function savedElement(tx: Tx, player: Player, ingredients: Quantities): Promise<string | null> {
  const powers = await activePowers(tx, player);
  if (!powers || randomInt(HUNDRED) >= powerOf(powers.learned, "lump")) return null;
  const ranked = Object.keys(ingredients).flatMap((item) => {
    const rank = rankOfElement(item);
    return rank === null ? [] : [{ item, rank }];
  });
  const best = ranked.filter((r) => r.rank === Math.max(...ranked.map((o) => o.rank)));
  if (best.length === 0) return null;
  const { item } = best[randomInt(best.length)];
  await change(tx, player.user_id, { [item]: 1 }, "class:lump");
  return item;
}
/** « Prime spéciale » : une quête quotidienne de l'école donne un élément que la classe cherche. */
export async function questBonus(tx: Tx, player: Player): Promise<string | null> {
  const powers = await activePowers(tx, player);
  if (!powers || !powerOf(powers.learned, "bonus")) return null;
  const wanted = powers.row.needs.filter((n) => n.quantity > n.given && rankOfElement(n.item) !== null);
  if (wanted.length === 0) return null;
  const { item } = wanted[pickIndex(wanted.map((n) => n.quantity - n.given))];
  await change(tx, player.user_id, { [item]: 1 }, "class:bonus");
  return item;
}

function addKnowledgePoint(row: RaceRow) {
  row.knowledge_points++;
  row.knowledge_earned++;
  const every = powerOf(learnedIn(row), "wheel");
  if (!every) return;
  row.used.towardsWheel = (row.used.towardsWheel ?? 0) + 1;
  if (row.used.towardsWheel < every) return;
  row.used.towardsWheel = 0;
  row.wheels++;
}

/** Si tout est réuni, valide l'objectif et tire le suivant. */
async function finishObjective(tx: Tx, player: Player, { schoolClass, members, row }: State): Promise<boolean> {
  if (!isComplete(row.needs)) return false;
  const now = new Date();
  const learned = learnedIn(row);
  row.level++;
  await tx.query("INSERT INTO class_objectives (class_id, season, level, started_at, completed_at) VALUES ($1, $2, $3, $4, $5)", [row.class_id, row.season, row.level, row.objective_since, now]);
  // Un point de savoir, puis un rouage, et ainsi de suite.
  const prize = row.level % 2 === 1 ? "knowledge" : "wheel";
  if (prize === "knowledge") addKnowledgePoint(row);
  else row.wheels++;
  row.school_points += SCHOOL_POINTS_PER_MEMBER * members.length;
  row.last_completed_at = now;
  row.objective_since = now;

  const vigour = powerOf(learned, "pa");
  if (vigour) await offer(tx, members, "class:pa", { items: { Pa: vigour } });
  const pride = powerOf(learned, "pride");
  if (pride) await offer(tx, members, "class:pride", { reputation: { [schoolClass.school]: pride } });
  const { needs, procs } = drawObjective({ level: row.level + 1, members: members.length, school: schoolClass.school, learned }, randomInt);
  row.needs = needs;
  await count(tx, player.user_id, { rnbobj: 1 });
  await log(tx, schoolClass.id, player, "completed", { details: { level: row.level, prize, powers: [...(vigour ? ["pa"] : []), ...(pride ? ["pride"] : []), ...procs] } });
  return true;
}

const jokerPrice = (row: RaceRow, members: number) => members * JOKER_COST_PER_MEMBER - powerOf(learnedIn(row), "negoc", members);
const maxJokers = (row: RaceRow) => 1 + powerOf(learnedIn(row), "jk");
function jokerBlocker(row: RaceRow, members: number, gold: number): string | null {
  if (row.jokers_bought >= maxJokers(row) || row.jokers >= maxJokers(row)) return "Votre classe ne peut pas acheter d'autre joker.";
  return gold < jokerPrice(row, members) ? "Il n'y a pas assez de kubors dans le coffre." : null;
}
function jokerUseBlocker(row: RaceRow): string | null {
  if (row.jokers === 0) return "Vous n'avez pas de joker.";
  return row.needs.filter((n) => n.given < n.quantity).length > 1 ? "Un joker termine un objectif quand il ne reste qu'une sorte d'ingrédient à donner." : null;
}

// --- Actions spéciales ---

const ONCE = ["exch", "bours", "actpl", "actrec"];
const ON_NEED = ["gugive", "scgive", "cancel"];
const teleportsLeft = (row: RaceRow) => {
  const { teleports } = row.used;
  return powerOf(learnedIn(row), "tp") - (teleports?.day === parisToday() ? teleports.count : 0);
};

/** Pourquoi une action débloquée ne peut pas servir maintenant, ou null. */
function actionBlocker(id: string, { schoolClass, members, row }: State, need?: Need): string | null {
  const cost = powerOf(learnedIn(row), id, members.length);
  if (ONCE.includes(id) && row.used.actions?.[id] === row.level) return "Cette action a déjà servi pendant cet objectif.";
  if (ON_NEED.includes(id) && (!need || need.given >= need.quantity)) return "Cet ingrédient n'est pas demandé.";
  switch (id) {
    case "exch": case "cancel":
      if (id === "cancel" && !itemInfo(need!.item)?.playable) return "Cet ingrédient n'est pas un objet magique.";
      return row.wheels < cost ? "Il n'y a pas assez de rouages." : null;
    case "actpl": case "actrec": return row.wheels < 1 ? "Il n'y a pas assez de rouages." : null;
    case "bours": return schoolClass.gold < cost ? "Il n'y a pas assez de kubors dans le coffre." : null;
    case "gugive":
      if (Math.floor(need!.quantity / 2) <= need!.given) return "La quantité est trop faible.";
      return schoolClass.guild_reputation < cost ? "Il n'y a pas assez de réputation Guilde dans le coffre." : null;
    case "scgive": return schoolClass.school_reputation < cost ? "Il n'y a pas assez de réputation de l'école dans le coffre." : null;
    case "tp": return teleportsLeft(row) <= 0 ? "Il ne reste plus de téléporteur aujourd'hui." : null;
  }
  throw new Error(`action inconnue : ${id}`);
}

async function runAction(tx: Tx, player: Player, state: State, id: string, item: string | null) {
  const { schoolClass, members, row } = state;
  const cost = powerOf(learnedIn(row), id, members.length);
  if (!cost) throw new HttpError(409, "Votre classe n'a pas ce savoir.");
  const need = row.needs.find((n) => n.item === item);
  const blocked = actionBlocker(id, state, need);
  if (blocked) throw new HttpError(409, blocked);
  if (ONCE.includes(id)) row.used.actions = { ...row.used.actions, [id]: row.level };
  const pay = (column: "gold" | "guild_reputation" | "school_reputation") => tx.query(`UPDATE classes SET ${column} = ${column} - $2 WHERE id = $1`, [schoolClass.id, cost]);
  const drop = () => row.needs.splice(row.needs.indexOf(need!), 1);
  switch (id) {
    case "exch":
      row.wheels -= cost;
      addKnowledgePoint(row);
      break;
    case "bours":
      await pay("gold");
      row.wheels++;
      break;
    case "actpl": case "actrec":
      row.wheels--;
      await addItem(tx, schoolClass.id, `Sct(${id})`, members.length);
      break;
    case "gugive":
      await pay("guild_reputation");
      need!.quantity = Math.floor(need!.quantity / 2);
      break;
    case "scgive":
      await pay("school_reputation");
      drop();
      break;
    case "cancel":
      row.wheels -= cost;
      drop();
      break;
    case "tp":
      if (player.place_id === WELL) throw new HttpError(409, "Vous êtes déjà au puits hermétique.");
      await requireNoPlay(tx, player);
      row.used.teleports = { day: parisToday(), count: powerOf(learnedIn(row), "tp") - teleportsLeft(row) + 1 };
      await goTo(tx, player, WELL);
      await count(tx, player.user_id, { rtp: 1 });
  }
  await log(tx, schoolClass.id, player, "action", { details: { knowledge: id, ...(item && { item }) } });
}

// --- Récompenses ---

/** Présent depuis le début de la dernière lutte, ou arrivé dans les 24 heures d'une classe neuve. */
const isFounder = (schoolClass: SchoolClass, m: Member) =>
  m.joined_at <= raceStart(lastEnded()) || m.joined_at.getTime() <= schoolClass.created_at.getTime() + DAY_MS;

/** Les autres reçoivent les gains communs s'ils ont vécu un objectif entier. */
async function rewardedMembers(tx: Tx, schoolClass: SchoolClass, members: Member[], season: number): Promise<Member[]> {
  const { rows: [last] } = await tx.query<{ started_at: Date | null }>("SELECT max(started_at) AS started_at FROM class_objectives WHERE class_id = $1 AND season = $2", [schoolClass.id, season]);
  return members.filter((m) => isFounder(schoolClass, m) || (last.started_at && m.joined_at <= last.started_at));
}

function drawSecretRecipe(kind: "obj" | "avatar"): string {
  const pool = recipes.filter((r) => r.sources.some((s) => s.way === "secretrace") && (r.category === "object") === (kind === "obj"));
  return pool[randomInt(pool.length)].id;
}
/** Plus une recette demande de réputation à l'achat, plus elle est rare : c'est le poids « race » de l'archive. */
function drawOtherRecipe(school: School): string {
  const pool = recipes.flatMap((r) => (r.school === "gu" || r.school === school ? [] : r.sources.filter((s) => s.way === "race").map((s) => ({ id: r.id, weight: s.weight }))));
  return pool[pickIndex(pool.map((p) => p.weight))].id;
}

async function giveReward(tx: Tx, schoolClass: SchoolClass, members: Member[], rewarded: Member[], { id, reward }: WheelReward) {
  const cause = `class:reward:${id}`;
  const amount = reward.perMember ? members.length : reward.amount;
  switch (reward.type) {
    case "token": return offer(tx, rewarded, cause, { items: { tokens: amount } });
    case "reput": {
      const schools = TRUE_SCHOOLS.filter((s) => (s === schoolClass.school) === reward.own);
      return offer(tx, rewarded, cause, { reputation: Object.fromEntries(schools.map((s) => [s, amount])) });
    }
    case "randomrecipe": return offer(tx, rewarded, cause, { randomRecipe: { minWeight: reward.minWeight, maxWeight: reward.maxWeight } });
    case "item":
      if (reward.all) return offer(tx, rewarded, cause, { items: { [reward.item]: amount } });
      return addItem(tx, schoolClass.id, reward.item, amount);
    case "secretrecipe": case "otherrecipe":
      for (let i = 0; i < amount; i++) {
        await addItem(tx, schoolClass.id, `Recipe(${reward.type === "secretrecipe" ? drawSecretRecipe(reward.kind) : drawOtherRecipe(schoolClass.school)})`, 1);
      }
  }
}

const schoolRank = async (tx: Tx, season: number, school: School) =>
  (await tx.query<{ school_ranks: Record<School, number> }>("SELECT school_ranks FROM races WHERE season = $1", [season])).rows[0]?.school_ranks[school] ?? TRUE_SCHOOLS.length;

export function registerClassRace(app: FastifyInstance, asPlayer: AsPlayer) {
  const body = (properties: Record<string, object>, required = Object.keys(properties)) => ({ type: "object", required, additionalProperties: false, properties });
  const itemSchema = { type: "string", maxLength: 40 };

  app.get("/api/race", (request) =>
    asPlayer(request, async (tx) => {
      await settleRaces(tx);
      const race = raceAt();
      const { rows } = await tx.query<{ id: number; name: string; school: School; level: number }>(
        `SELECT id, name, r.school, level FROM class_races r JOIN classes ON id = class_id WHERE season = $1 AND level > 0 ORDER BY ${RANKING} LIMIT 50`,
        [race.season],
      );
      return { race, schools: (await schoolScores(tx, race.season)).map((s) => ({ ...s, name: SCHOOLS[s.school] })), classes: rows.map((c, i) => ({ ...c, rank: i + 1 })) };
    }),
  );

  app.get("/api/class/race", (request) =>
    asPlayer(request, async (tx, player) => {
      const { schoolClass, members, row } = await openRace(tx, player);
      const race = raceAt();
      const { rights } = members.find((m) => m.user_id === player.user_id)!;
      const items = await readItems(tx, schoolClass.id);
      const chest = Object.entries(items).map(([item, quantity]) => ({ item, name: chestItemName(item), quantity, isRecipe: Boolean(recipeIn(item)) }));
      const shared = {
        race,
        rights,
        gold: schoolClass.gold,
        blocked: members.length < MIN_MEMBERS ? ONLY_IN_TEAM : null,
        /** Récompenses à distribuer, et membres qui peuvent les recevoir. */
        prizes: chest.filter((c) => !Object.values(DOUBLERS).includes(c.item)),
        receivers: members.filter((m) => isFounder(schoolClass, m)).map((m) => m.username),
        doublers: { play: items[DOUBLERS.play] ?? 0, brew: items[DOUBLERS.brew] ?? 0 },
      };
      if (!row) return { ...shared, state: null };

      const state = { schoolClass, members, row };
      const learned = learnedIn(row);
      const size = members.length;
      const canPlay = race.running && !shared.blocked;
      const tactician = hasRight(rights, "tactician");
      const actions = canPlay ? [...ONCE, "tp"].filter((id) => powerOf(learned, id)) : [];
      const stock = await readInventory(tx, player.user_id);
      const rank = await schoolRank(tx, race.season, schoolClass.school);
      return {
        ...shared,
        state: {
          level: row.level,
          rank: row.rank,
          wheels: row.wheels,
          objective: canPlay
            ? {
                needs: row.needs.map((n) => ({
                  ...n,
                  actions: tactician
                    ? ON_NEED.filter((id) => powerOf(learned, id) && (id !== "cancel" || itemInfo(n.item)?.playable) && n.given < n.quantity).map((id) => ({
                        id, name: knowledgeById.get(id)!.name, description: describeKnowledge(knowledgeById.get(id)!, learned.points[id] ?? 1, size), blocked: actionBlocker(id, state, n),
                      }))
                    : [],
                })),
                /** Au puits seulement : ce que ce joueur peut donner. */
                atWell: player.place_id === WELL,
                offers: Object.fromEntries(Object.entries(stock).filter(([item]) => isAccepted(item, row.needs, learned))),
                payment: acceptsPayment(row.needs, learned) ? powerOf(learned, "bakch") : null,
              }
            : null,
          jokers: { owned: row.jokers, price: jokerPrice(row, size), buyBlocked: jokerBlocker(row, size, schoolClass.gold), useBlocked: jokerUseBlocker(row) },
          actions: actions.map((id) => {
            const k = knowledgeById.get(id)!;
            return {
              id, name: id === "tp" ? `${k.name} (${teleportsLeft(row)})` : k.name, description: describeKnowledge(k, learned.points[id] ?? 1, size),
              // Le téléporteur sert à tous les membres, les autres actions aux tacticiens.
              blocked: id !== "tp" && !tactician ? "Il faut être tacticien pour cela." : actionBlocker(id, state),
            };
          }),
          reputations: { guild: powerOf(learned, "gugive") > 0, school: powerOf(learned, "scgive") > 0 },
          points: row.knowledge_points,
          earned: row.knowledge_earned,
          tree: treeOf(schoolClass.school).map((k) => {
            const level = row.knowledge[k.id] ?? 0;
            return {
              id: k.id, name: k.name, place: k.place, max: k.max, level, after: k.after.filter((id) => knowledgeById.get(id)!.school === null || knowledgeById.get(id)!.school === schoolClass.school),
              current: level ? describeKnowledge(k, level, size) : null, next: level < k.max ? describeKnowledge(k, level + 1, size) : null, blocked: knowledgeBlocker(k, learned, row.knowledge_earned),
            };
          }),
          spied: row.spied && { id: row.spied, name: knowledgeById.get(row.spied)!.name, description: describeKnowledge(knowledgeById.get(row.spied)!, 1, size) },
          schoolRank: race.running ? null : rank,
          maxSteps: maxSteps(rank),
          rewards: wheelRewards.map(({ id, name, summary, line, step }) => ({ id, name, summary, line, step })),
        },
      };
    }),
  );

  /** Donne des ingrédients au puits. Rend ce qui a servi : le reste n'est pas pris. */
  app.post<{ Body: { level: number; items: Quantities; payments?: number } }>(
    "/api/class/race/give",
    {
      schema: {
        body: body(
          {
            level: { type: "integer", minimum: 0 },
            items: { type: "object", maxProperties: 60, propertyNames: itemSchema, additionalProperties: { type: "integer", minimum: 1, maximum: 9999 } },
            payments: { type: "integer", minimum: 0, maximum: 9999 },
          },
          ["level", "items"],
        ),
      },
    },
    (request) =>
      asPlayer(request, async (tx, player) => {
        const { level, items, payments = 0 } = request.body;
        const state = await running(tx, player);
        const { schoolClass, row } = state;
        if (player.place_id !== WELL) throw new HttpError(409, "Le puits hermétique est au Donjon K.");
        if (level !== row.level) throw new HttpError(409, "Un autre membre a déjà rempli cet objectif. Vous n'avez rien perdu : voici le nouveau.");
        const learned = learnedIn(row);
        const { needs, used, payments: paid, given, powers } = contribute(row.needs, items, payments, schoolClass.school, learned, randomInt);
        if (Object.keys(given).length === 0) return { given, used: {}, completed: false };
        const gold = paid * powerOf(learned, "bakch");
        await change(tx, player.user_id, { ...Object.fromEntries(Object.entries(used).map(([item, n]) => [item, -n])), gold: -gold }, `class:give:${schoolClass.id}`);
        row.needs = needs;
        await log(tx, schoolClass.id, player, "given", { gold: gold || null, details: { given, powers } });
        await count(tx, player.user_id, { rnbing: Object.values(given).reduce((sum, n) => sum + n, 0) });
        const completed = await finishObjective(tx, player, state);
        await save(tx, row);
        return { given, used, completed };
      }),
  );

  app.post("/api/class/race/joker/buy", async (request, reply) => {
    await asPlayer(request, async (tx, player) => {
      const { schoolClass, members, row } = await running(tx, player, "tactician");
      const blocked = jokerBlocker(row, members.length, schoolClass.gold);
      if (blocked) throw new HttpError(409, blocked);
      const price = jokerPrice(row, members.length);
      await tx.query("UPDATE classes SET gold = gold - $2 WHERE id = $1", [schoolClass.id, price]);
      row.jokers++;
      row.jokers_bought++;
      await save(tx, row);
      await log(tx, schoolClass.id, player, "joker", { gold: price });
    });
    return reply.code(204).send();
  });

  app.post("/api/class/race/joker/use", async (request, reply) => {
    await asPlayer(request, async (tx, player) => {
      const state = await running(tx, player, "tactician");
      const { schoolClass, row } = state;
      const blocked = jokerUseBlocker(row);
      if (blocked) throw new HttpError(409, blocked);
      row.jokers--;
      row.needs = row.needs.map((n) => ({ ...n, given: n.quantity }));
      await log(tx, schoolClass.id, player, "jokerUsed");
      await finishObjective(tx, player, state);
      await save(tx, row);
    });
    return reply.code(204).send();
  });

  app.post<{ Body: { id: string } }>("/api/class/race/knowledge", { schema: { body: body({ id: itemSchema }) } }, async (request, reply) => {
    await asPlayer(request, async (tx, player) => {
      const { schoolClass, row } = await running(tx, player, "researcher");
      const k = treeOf(schoolClass.school).find((o) => o.id === request.body.id);
      if (!k) throw new HttpError(404, "Ce savoir n'existe pas dans votre école.");
      if (row.knowledge_points < 1) throw new HttpError(409, "Votre classe n'a pas de point de savoir à dépenser.");
      const blocked = knowledgeBlocker(k, learnedIn(row), row.knowledge_earned);
      if (blocked) throw new HttpError(409, blocked);
      row.knowledge_points--;
      row.knowledge[k.id] = (row.knowledge[k.id] ?? 0) + 1;
      if (k.id === "spy") row.spied = spyOn(schoolClass.school, randomInt);
      await save(tx, row);
      await log(tx, schoolClass.id, player, "learned", { details: { knowledge: k.id, points: row.knowledge[k.id] } });
      if (k.id === "spy") await log(tx, schoolClass.id, player, "learned", { details: { knowledge: row.spied!, points: 1 } });
    });
    return reply.code(204).send();
  });

  app.post<{ Body: { id: string; item?: string } }>(
    "/api/class/race/action",
    { schema: { body: body({ id: { enum: [...ONCE, ...ON_NEED, "tp"] }, item: itemSchema }, ["id"]) } },
    async (request, reply) => {
      const { id, item = null } = request.body;
      await asPlayer(request, async (tx, player) => {
        const state = await running(tx, player, id === "tp" ? undefined : "tactician");
        await runAction(tx, player, state, id, item);
        await finishObjective(tx, player, state);
        await save(tx, state.row);
      });
      return reply.code(204).send();
    },
  );

  app.post<{ Body: { lines: number[] } }>(
    "/api/class/race/wheels",
    { schema: { body: body({ lines: { type: "array", minItems: LINES, maxItems: LINES, items: { type: "integer", minimum: 0, maximum: maxSteps(1) } } }) } },
    async (request, reply) => {
      const { lines } = request.body;
      await asPlayer(request, async (tx, player) => {
        const { schoolClass, members, row } = await openRace(tx, player, "treasurer");
        const { running, season } = raceAt();
        if (running) throw new HttpError(409, "Les récompenses se choisissent pendant la semaine de trêve.");
        const spent = lines.reduce((sum, n) => sum + n, 0);
        const reached = reachedRewards(lines);
        if (reached.length === 0) throw new HttpError(409, "Ces rouages n'atteignent aucune récompense.");
        if (!row || row.wheels < spent) throw new HttpError(409, "Votre classe n'a pas assez de rouages.");
        if (Math.max(...lines) > maxSteps(await schoolRank(tx, season, schoolClass.school))) throw new HttpError(409, "Votre école n'est pas assez bien classée pour ces récompenses.");
        row.wheels -= spent;
        await save(tx, row);
        const rewarded = await rewardedMembers(tx, schoolClass, members, season);
        for (const reward of reached) await giveReward(tx, schoolClass, members, rewarded, reward);
        await log(tx, schoolClass.id, player, "rewards", { details: { rewards: reached.map((r) => r.summary) } });
      });
      return reply.code(204).send();
    },
  );

  app.post<{ Body: { item: string; username: string } }>("/api/class/race/award", { schema: { body: body({ item: itemSchema, username: itemSchema }) } }, async (request, reply) => {
    const { item, username } = request.body;
    await asPlayer(request, async (tx, player) => {
      const { schoolClass, members } = await openRace(tx, player, "treasurer");
      const member = findMember(members, username);
      if (!isFounder(schoolClass, member)) throw new HttpError(409, "Ce joueur est arrivé pendant la lutte : il devra attendre la suivante.");
      if (Object.values(DOUBLERS).includes(item)) throw new HttpError(409, "Cet objet se partage, il ne se distribue pas.");
      const recipe = recipeIn(item);
      if (recipe) {
        const { rowCount } = await tx.query("SELECT 1 FROM gifts WHERE user_id = $1 AND gift->>'recipe' = $2", [member.user_id, recipe]);
        if (rowCount || (await knownRecipes(tx, member.user_id)).has(recipe)) throw new HttpError(409, "Ce joueur connaît déjà cette recette.");
      }
      await takeItem(tx, schoolClass.id, item);
      await offer(tx, [member], "class:award", recipe ? { recipe } : { items: { [item]: 1 } });
      await log(tx, schoolClass.id, player, "awarded", { target: member.user_id, details: { item: chestItemName(item) } });
    });
    return reply.code(204).send();
  });

  app.post<{ Body: { what: keyof typeof DOUBLERS } }>("/api/class/race/double", { schema: { body: body({ what: { enum: Object.keys(DOUBLERS) } }) } }, (request) =>
    asPlayer(request, async (tx, player) => {
      const { what } = request.body;
      const { schoolClass, row } = await running(tx, player);
      let items: Quantities;
      if (what === "brew") {
        if (!player.last_brew) throw new HttpError(409, "Votre dernière recette ne peut pas être doublée.");
        items = { [player.last_brew.item]: player.last_brew.quantity };
        await tx.query("UPDATE players SET last_brew = NULL WHERE user_id = $1", [player.user_id]);
      } else {
        const { rows: [play] } = await tx.query<{ id: number; gains: { items: Quantities }; doubled: boolean; ended_at: Date }>(
          "SELECT id, gains, doubled, ended_at FROM plays WHERE user_id = $1 AND status = 'finished' ORDER BY ended_at DESC LIMIT 1",
          [player.user_id],
        );
        if (!play || play.ended_at < raceStart(row.season)) throw new HttpError(409, "Jouez d'abord une partie.");
        if (play.doubled) throw new HttpError(409, "Les éléments de cette partie ont déjà été doublés.");
        items = Object.fromEntries(Object.entries(play.gains.items).filter(([item]) => rankOfElement(item) !== null));
        await tx.query("UPDATE plays SET doubled = true WHERE id = $1", [play.id]);
      }
      await takeItem(tx, schoolClass.id, DOUBLERS[what]);
      await change(tx, player.user_id, items, `class:double:${what}`);
      return { items };
    }),
  );

  app.post<{ Body: { target: "guild" | "school"; points: number } }>(
    "/api/class/chest/reputation",
    { schema: { body: body({ target: { enum: ["guild", "school"] }, points: { type: "integer", minimum: 1, maximum: 1_000_000 } }) } },
    async (request, reply) => {
      const { target, points } = request.body;
      await asPlayer(request, async (tx, player) => {
        const { schoolClass, row } = await running(tx, player);
        if (!powerOf(learnedIn(row), target === "guild" ? "gugive" : "scgive")) throw new HttpError(409, "Débloquez d'abord un savoir qui utilise cette réputation.");
        const school = target === "guild" ? "gu" : schoolClass.school;
        if ((await readReputations(tx, player.user_id))[school] < points) throw new HttpError(409, "Vous n'avez pas assez de réputation.");
        await changeReputation(tx, player.user_id, { [school]: -points }, `class:gift:${schoolClass.id}`);
        const column = target === "guild" ? "guild_reputation" : "school_reputation";
        await tx.query(`UPDATE classes SET ${column} = ${column} + $2 WHERE id = $1`, [schoolClass.id, points]);
        await log(tx, schoolClass.id, player, "reputation", { details: { school, points } });
        await count(tx, player.user_id, { rdonr: points });
      });
      return reply.code(204).send();
    },
  );
}
