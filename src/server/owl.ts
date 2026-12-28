/** Chouettex rend visite aux joueurs : débutant égaré, alchimiste épuisé, courrier. */
import { acquire, lose, owns } from "./belongings.ts";
import type { Tx } from "./db.ts";
import { FIRST_QUEST } from "./conditions.ts";
import { goTo, requireNoPlay, type Player } from "./player.ts";
import type { Quantities } from "../quantities.ts";
import { change } from "./wallet.ts";

const ALTUS_PLACE = "grenie";
/** Le sifflet marque la fin des débuts : son porteur sait se débrouiller. */
export const WHISTLE = "siflex";
/** Data.NOOB_RECALL : parties sans avancer avant un rappel. */
const RECALL_PLAYS = 4;
/** Souvenirs que les visites attendent, d'après effects.xml. */
const LIST_REMINDER = "nblq";
const RECALL = "nbtp";
const QUEST_REMINDER = "nbrq";
const TIRED = "tired";
const TONIC_GIVEN = "chxpa";
const NEW_MESSAGE = "newmsg";

/** Une quête commence ou se termine : le compte des parties repart de zéro, et les rappels n'ont plus lieu d'être. */
export async function questMoved(tx: Tx, userId: number): Promise<void> {
  await tx.query("UPDATE players SET idle_plays = 0 WHERE user_id = $1", [userId]);
  await lose(tx, userId, LIST_REMINDER, RECALL, QUEST_REMINDER);
}

/** Après une partie, rappelle au débutant sa quête, ou la liste d'Altus s'il n'en suit aucune. */
export async function remindBeginner(tx: Tx, player: Player, quest: string | null): Promise<void> {
  if (quest === FIRST_QUEST) return;
  const { rows: [{ idle_plays }] } = await tx.query<{ idle_plays: number }>("UPDATE players SET idle_plays = idle_plays + 1 WHERE user_id = $1 RETURNING idle_plays", [player.user_id]);
  if (idle_plays % RECALL_PLAYS) return;
  if (await owns(tx, player.user_id, WHISTLE)) return;
  await acquire(tx, player.user_id, ...(quest ? [QUEST_REMINDER] : [LIST_REMINDER, ...(player.place_id === ALTUS_PLACE ? [] : [RECALL])]));
}

export async function followToAltus(tx: Tx, player: Player): Promise<void> {
  await requireNoPlay(tx, player);
  await lose(tx, player.user_id, RECALL);
  await goTo(tx, player, ALTUS_PLACE);
}

/** Le premier jour où un joueur s'épuise sans potion, Chouettex lui en apporte une. L'archive ne dit pas quand : ce choix est de ce remake. */
export async function noticeTired(tx: Tx, userId: number): Promise<void> {
  const { rowCount: isWornOut } = await tx.query(
    "SELECT 1 FROM players WHERE user_id = $1 AND energy = 0 AND NOT EXISTS (SELECT 1 FROM inventory_items WHERE user_id = $1 AND item = 'Pa' AND quantity > 0)",
    [userId],
  );
  if (isWornOut && !(await owns(tx, userId, TONIC_GIVEN))) await acquire(tx, userId, TIRED);
}
export async function acceptTonic(tx: Tx, player: Player): Promise<Quantities> {
  if (!(await acquire(tx, player.user_id, TONIC_GIVEN))) return {};
  const gift = { Pa: 1 };
  await change(tx, player.user_id, gift, "owl:tonic");
  return gift;
}

export const announceMessage = (tx: Tx, userId: number) => acquire(tx, userId, NEW_MESSAGE);
export const messagesSeen = (tx: Tx, userId: number) => lose(tx, userId, NEW_MESSAGE);
