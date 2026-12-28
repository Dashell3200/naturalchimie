/** A player's row, and the rules on where they can go. */
import type { School } from "../schoolNames.ts";
import { reach } from "./counters.ts";
import type { Tx } from "./db.ts";
import { HttpError } from "./errors.ts";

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
  /** Points de déplacement. */
  energy: number;
  grade_choice: string[] | null;
  keeper_away_until: Date | null;
  face: number[];
  /** Faux tant que le joueur n'a pas choisi son personnage. */
  face_chosen: boolean;
  /** Titre affiché, comme « quest:15 ». */
  title: string | null;
  /** Privé de parole jusqu'à cette date par un modérateur. */
  muted_until: Date | null;
  /** Délai après avoir quitté sa classe pendant une lutte. */
  no_class_until: Date | null;
  /** Semaine de coupe où le joueur a quitté une école. */
  left_school_week: number | null;
  /** Mode admin des essais : ne manque jamais de rien. */
  admin: boolean;
  /** Dernier objet transmuté, que la classe peut doubler. */
  last_brew: { item: string; quantity: number } | null;
};

/** Vrai quand une recette a fait fuir le gardien des chaudrons, jusqu'à la relève. */
export const isKeeperAway = (player: Player): boolean => player.keeper_away_until !== null && player.keeper_away_until > new Date();

export const readPlayer = async (tx: Tx, userId: number): Promise<Player> => (await tx.query<Player>("SELECT * FROM players WHERE user_id = $1", [userId])).rows[0];
/** Relit le joueur après un changement, dans la même transaction. */
export const reread = (tx: Tx, player: Player): Promise<Player> => readPlayer(tx, player.user_id);

/** `part` compte depuis 0, comme dans avatarParts.ts ; les tableaux de PostgreSQL comptent depuis 1. */
export async function changeFacePart(tx: Tx, player: Player, part: number, value: number): Promise<void> {
  await tx.query("UPDATE players SET face[$2] = $3 WHERE user_id = $1", [player.user_id, part + 1, value]);
}

export async function endConversation(tx: Tx, userId: number): Promise<void> {
  await tx.query("DELETE FROM conversations WHERE user_id = $1", [userId]);
}

/** Certaines actions changeraient le lieu ou l'école au milieu d'une partie. */
export async function requireNoPlay(tx: Tx, player: Player): Promise<void> {
  const { rowCount } = await tx.query("SELECT 1 FROM plays WHERE user_id = $1 AND status = 'active'", [player.user_id]);
  if (rowCount) throw new HttpError(409, "Terminez d'abord votre partie en cours.");
}
/** Change de lieu. La conversation en cours s'arrête là. */
export async function goTo(tx: Tx, player: Player, place: string): Promise<void> {
  await endConversation(tx, player.user_id);
  await tx.query("UPDATE players SET place_id = $2 WHERE user_id = $1", [player.user_id, place]);
  await tx.query("INSERT INTO visited_places (user_id, place_id) VALUES ($1, $2), ($1, $3) ON CONFLICT DO NOTHING", [player.user_id, player.place_id, place]);
  const { rows: [{ visited }] } = await tx.query<{ visited: number }>("SELECT count(*)::int AS visited FROM visited_places WHERE user_id = $1", [player.user_id]);
  await reach(tx, player.user_id, "zone", visited);
}

export async function findUser(tx: Tx, username: string, missing = "Ce joueur n'existe pas."): Promise<{ id: number; username: string }> {
  const { rows } = await tx.query<{ id: number; username: string }>("SELECT id, username FROM users WHERE lower(username) = lower($1)", [username]);
  if (!rows[0]) throw new HttpError(404, missing);
  return rows[0];
}
