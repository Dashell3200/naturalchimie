/** The players' accounts: how one starts, changes name and ends, however the player signs in. */
import { MAX_USERNAME, MIN_USERNAME } from "@naturalchimie/common/limits.ts";
import type { Player } from "./player.ts";
import { parisDay } from "./calendar.ts";
import { forgetMember } from "./classes.ts";
import type { Db, Tx } from "./db.ts";
import { randomFace } from "./face.ts";
import { leaveMailbox } from "./mailbox.ts";
import { welcome } from "./progress.ts";
import { startPrologue } from "./quests.ts";

/** The new player's number, or null if the name is taken. */
export async function createAccount(tx: Tx, username: string, sponsor: number | null, dailyTokens: number): Promise<number | null> {
  const { rows: [user] } = await tx.query<{ id: number }>("INSERT INTO users (username) VALUES ($1) ON CONFLICT DO NOTHING RETURNING id", [username]);
  if (!user) return null;
  await tx.query("INSERT INTO players (user_id, tokens, tokens_refilled_on, face, sponsor_id) VALUES ($1, 0, $2, $3, $4)", [user.id, parisDay(), randomFace(), sponsor]);
  await welcome(tx, user.id, dailyTokens);
  await startPrologue(tx, user.id);
  return user.id;
}

/** The link with the member of Eternaltwin a player is: their number there never changes, unlike their name. */
export const linkMember = (tx: Tx, userId: number, member: string) => tx.query("INSERT INTO identities (user_id, provider, subject) VALUES ($1, 'eternaltwin', $2)", [userId, member]);
export const findByMember = async (tx: Tx, member: string) =>
  (await tx.query<{ user_id: number }>("SELECT user_id FROM identities WHERE provider = 'eternaltwin' AND subject = $1", [member])).rows[0]?.user_id ?? null;
export const memberOf = async (tx: Tx, userId: number) =>
  (await tx.query<{ subject: string }>("SELECT subject FROM identities WHERE provider = 'eternaltwin' AND user_id = $1", [userId])).rows[0]?.subject ?? null;

/** The name in the game of those of these members who play it. */
export const playersAmong = async (db: Db, members: string[]): Promise<Map<string, string>> =>
  new Map(members.length ? (await db.query<{ subject: string; username: string }>("SELECT subject, username FROM identities JOIN users ON users.id = user_id WHERE provider = 'eternaltwin' AND subject = ANY($1)", [members])).rows.map((r) => [r.subject, r.username]) : []);

export async function deleteAccount(tx: Tx, player: Player): Promise<void> {
  await forgetMember(tx, player);
  await leaveMailbox(tx, player.user_id);
  await tx.query("DELETE FROM users WHERE id = $1", [player.user_id]);
}

const ANONYMOUS = "Alchimiste";
/** A name of the game made from any other: « Zoé la Fée » becomes « Zoe-la-Fee ». */
export function gameName(name: string): string {
  const plain = name.normalize("NFD").replace(/\p{M}/gu, "").replace(/[^A-Za-z0-9_]+/g, "-").replace(/^-+|-+$/g, "").slice(0, MAX_USERNAME).replace(/-+$/, "");
  return plain.length >= MIN_USERNAME ? plain : ANONYMOUS;
}

/** Tries a name, then the same with a number, until `take` accepts one. */
export async function firstFreeName<T>(name: string, take: (candidate: string) => Promise<T | null>): Promise<T> {
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? "" : String(n < 20 ? n : Math.floor(Math.random() * 1e9));
    const taken = await take(name.slice(0, MAX_USERNAME - suffix.length) + suffix);
    if (taken !== null) return taken;
  }
}

/** Follows a change of name at the provider. A player who only has a number behind the same name keeps it. */
export async function followName(tx: Tx, userId: number, name: string): Promise<void> {
  const wanted = gameName(name);
  const { rows: [{ username }] } = await tx.query<{ username: string }>("SELECT username FROM users WHERE id = $1 FOR UPDATE", [userId]);
  if (username === wanted || (username.startsWith(wanted) && /^\d+$/.test(username.slice(wanted.length)))) return;
  await firstFreeName(wanted, async (candidate) => {
    // Somebody else may be taking the same name right now: the refusal must not undo the rest.
    await tx.query("SAVEPOINT rename");
    try {
      await tx.query("UPDATE users SET username = $2 WHERE id = $1", [userId, candidate]);
      return candidate;
    } catch (error) {
      if ((error as { code?: string }).code !== "23505") throw error;
      await tx.query("ROLLBACK TO SAVEPOINT rename");
      return null;
    }
  });
}
