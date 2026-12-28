/** A player's row, and the rules on where they can go. */
import { say } from "@naturalchimie/common/text.ts";
import type { School } from "@naturalchimie/common/schools.ts";
import { reach } from "./counters.ts";
import type { Tx } from "../../core/db.ts";
import { HttpError } from "../../core/errors.ts";

export type Player = {
  user_id: number;
  place_id: string;
  grade: number;
  xp: number;
  gold: number;
  tokens: number;
  belt_size: number;
  school: School;
  schools_left: number;
  /** Movement points. */
  energy: number;
  grade_choice: string[] | null;
  keeper_away_until: Date | null;
  face: number[];
  /** False until the player has chosen their character. */
  face_chosen: boolean;
  /** Displayed title, such as « quest:15 ». */
  title: string | null;
  /** Barred from speaking until this date by a moderator. */
  muted_until: Date | null;
  /** Delay after leaving their class during a class race. */
  no_class_until: Date | null;
  /** Cup week in which the player left a school. */
  left_school_week: number | null;
  /** Admin test mode: never runs out of anything. */
  admin: boolean;
  /** Last transmuted item, which the class can double. */
  last_brew: { item: string; quantity: number } | null;
};

/** True when a recipe has made the cauldron keeper flee, until the changing of the guard. */
export const isKeeperAway = (player: Player): boolean => player.keeper_away_until !== null && player.keeper_away_until > new Date();

export const readPlayer = async (tx: Tx, userId: number): Promise<Player> => (await tx.query<Player>("SELECT * FROM players WHERE user_id = $1", [userId])).rows[0];
/** Reads the player again after a change, in the same transaction. */
export const reread = (tx: Tx, player: Player): Promise<Player> => readPlayer(tx, player.user_id);

/** `part` counts from 0, as in avatarParts.ts; PostgreSQL arrays count from 1. */
export async function changeFacePart(tx: Tx, player: Player, part: number, value: number): Promise<void> {
  await tx.query("UPDATE players SET face[$2] = $3 WHERE user_id = $1", [player.user_id, part + 1, value]);
}

export async function endConversation(tx: Tx, userId: number): Promise<void> {
  await tx.query("DELETE FROM conversations WHERE user_id = $1", [userId]);
}

/** Some actions would change the place or the school in the middle of a play. */
export async function requireNoPlay(tx: Tx, player: Player): Promise<void> {
  const { rowCount } = await tx.query("SELECT 1 FROM plays WHERE user_id = $1 AND status = 'active'", [player.user_id]);
  if (rowCount) throw new HttpError(409, say("errors.finishPlay"));
}
/** Changes place. The conversation in progress stops there. */
export async function goTo(tx: Tx, player: Player, place: string): Promise<void> {
  await endConversation(tx, player.user_id);
  await tx.query("UPDATE players SET place_id = $2 WHERE user_id = $1", [player.user_id, place]);
  await tx.query("INSERT INTO visited_places (user_id, place_id) VALUES ($1, $2), ($1, $3) ON CONFLICT DO NOTHING", [player.user_id, player.place_id, place]);
  const { rows: [{ visited }] } = await tx.query<{ visited: number }>("SELECT count(*)::int AS visited FROM visited_places WHERE user_id = $1", [player.user_id]);
  await reach(tx, player.user_id, "zone", visited);
}

export async function findUser(tx: Tx, username: string, missing = say("errors.unknownPlayer")): Promise<{ id: number; username: string }> {
  const { rows } = await tx.query<{ id: number; username: string }>("SELECT id, username FROM users WHERE lower(username) = lower($1)", [username]);
  if (!rows[0]) throw new HttpError(404, missing);
  return rows[0];
}
