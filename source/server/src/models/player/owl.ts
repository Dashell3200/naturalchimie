/** Chouettex visits the players: lost beginner, exhausted alchemist, mail. */
import { acquire, lose, owns } from "./belongings.ts";
import type { Tx } from "../../core/db.ts";
import { FIRST_QUEST } from "../world/conditions.ts";
import { goTo, requireNoPlay, type Player } from "./player.ts";
import type { Quantities } from "@naturalchimie/common/quantities.ts";
import { change } from "./wallet.ts";

const ALTUS_PLACE = "grenie";
/** The whistle marks the end of the early days: whoever carries it can manage alone. */
export const WHISTLE = "siflex";
/** Data.NOOB_RECALL: plays without progress before a reminder. */
const RECALL_PLAYS = 4;
/** Memories that the visits expect, according to effects.xml. */
const LIST_REMINDER = "nblq";
const RECALL = "nbtp";
const QUEST_REMINDER = "nbrq";
const TIRED = "tired";
const TONIC_GIVEN = "chxpa";
const NEW_MESSAGE = "newmsg";

/** A quest starts or ends: the play count restarts from zero, and the reminders no longer apply. */
export async function questMoved(tx: Tx, userId: number): Promise<void> {
  await tx.query("UPDATE players SET idle_plays = 0 WHERE user_id = $1", [userId]);
  await lose(tx, userId, LIST_REMINDER, RECALL, QUEST_REMINDER);
}

/** After a play, reminds the beginner of their quest, or of Altus's list if they follow none. */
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

/** The first day a player runs out of energy without a potion, Chouettex brings them one. The archive does not say when: this choice is this remake's. */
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
