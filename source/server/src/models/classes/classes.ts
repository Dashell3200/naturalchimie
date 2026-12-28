/** Classes: groups of 5 to 20 players from the same school, with a shared chest. */
import { say, type Text } from "@naturalchimie/common/text.ts";
import { APPLICATION_COST, hasRight, MAX_MEMBERS, MIN_MEMBERS, type Right, LEAVING_DELAY_DAYS, NEW_CLASS_HOURS } from "@naturalchimie/common/classRules.ts";
import type { School } from "@naturalchimie/common/schools.ts";
import type { LogDetails, LogKind } from "@naturalchimie/common/contract.ts";
import type { Db, Tx } from "../../core/db.ts";
import { DAY_MS, HOUR_MS } from "../../core/calendar.ts";
import { HttpError } from "../../core/errors.ts";
import { wornFace } from "../player/face.ts";
import { raceAt } from "./race.ts";
import type { Player } from "../player/player.ts";
import { change } from "../player/wallet.ts";

export const LOG_LINES = 50;

export type SchoolClass = { id: number; name: string; school: School; presentation: string; grade: number; recruiting: boolean; gold: number; guild_reputation: number; school_reputation: number; victories: number; created_at: Date };
export type Member = { user_id: number; username: string; face: number[]; school: School; grade: number; rights: Right[]; joined_at: Date };

/** Writes into the history. Without an author, the line comes from the game itself. */
export const log = (tx: Tx, classId: number, author: Player | null, kind: LogKind, { target = null, gold = null, details = null }: { target?: number | null; gold?: number | null; details?: LogDetails | null } = {}) =>
  tx.query(
    "INSERT INTO class_log (class_id, user_id, kind, target_id, gold, details, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7)",
    [classId, author?.user_id ?? null, kind, target, gold, details, new Date()],
  );

/** What a class chest contains, in the columns of the same name. */
type Chest = Pick<SchoolClass, "gold" | "guild_reputation" | "school_reputation">;
export async function changeChest(tx: Tx, classId: number, deltas: Partial<Chest>): Promise<void> {
  for (const [column, delta] of Object.entries(deltas)) {
    const { rowCount } = await tx.query(`UPDATE classes SET ${column} = ${column} + $2 WHERE id = $1 AND ${column} + $2 >= 0`, [classId, delta]);
    if (!rowCount) throw new HttpError(409, say(column === "gold" ? "errors.chestKubors" : "errors.chestReputation"));
  }
}

export const readMembers = async (tx: Tx, classId: number): Promise<Member[]> =>
  (await tx.query<Member>(
    `SELECT m.user_id, username, ${wornFace("p")} AS face, school, grade, rights, joined_at
     FROM class_members m JOIN users u ON u.id = m.user_id JOIN players p ON p.user_id = m.user_id
     WHERE class_id = $1 ORDER BY 'delegate' = ANY(rights) DESC, joined_at, m.user_id`,
    [classId],
  )).rows;

/** Why this class accepts nobody, or null. */
export function recruitingBlocker(schoolClass: SchoolClass, members: number): Text | null {
  if (members >= MAX_MEMBERS) return say("errors.classFull");
  if (!schoolClass.recruiting) return say("errors.classClosed");
  if (raceAt().running && members >= MIN_MEMBERS && Date.now() - schoolClass.created_at.getTime() >= NEW_CLASS_HOURS * HOUR_MS) {
    return say("errors.raceRecruiting", { members: MIN_MEMBERS, hours: NEW_CLASS_HOURS });
  }
  return null;
}

/** Why this player cannot join any class, or null. */
export async function playerBlocker(tx: Tx, player: Player, grade: number): Promise<Text | null> {
  if (player.school === "gu") return say("errors.needsSchool");
  if (player.grade < grade) return say("errors.needsGrade", { grade });
  const { rows: [taken] } = await tx.query<{ member: boolean; applied: boolean }>(
    "SELECT EXISTS (SELECT 1 FROM class_members WHERE user_id = $1) AS member, EXISTS (SELECT 1 FROM class_applications WHERE user_id = $1) AS applied",
    [player.user_id],
  );
  if (taken.member) return say("errors.inClass");
  if (taken.applied) return say("errors.applied");
  if (player.no_class_until && player.no_class_until > new Date()) {
    return say("errors.leftDuringRace", { when: { sayMoment: player.no_class_until.toISOString() } });
  }
  return null;
}

/** The player's class, with their rights, or null. `lock` prevents two members from changing it at once. */
export async function findOwnClass(tx: Tx, player: Player, lock = false): Promise<{ schoolClass: SchoolClass; rights: Right[] } | null> {
  const { rows: [membership] } = await tx.query<{ class_id: number }>("SELECT class_id FROM class_members WHERE user_id = $1", [player.user_id]);
  if (!membership) return null;
  const { rows: [schoolClass] } = await tx.query<SchoolClass>(`SELECT * FROM classes WHERE id = $1${lock ? " FOR UPDATE" : ""}`, [membership.class_id]);
  // Read again once the class is locked: a delegate may have changed these rights in the meantime.
  const { rows: [current] } = await tx.query<{ rights: Right[] }>("SELECT rights FROM class_members WHERE user_id = $1", [player.user_id]);
  return schoolClass && current ? { schoolClass, rights: current.rights } : null;
}

export async function ownClass(tx: Tx, player: Player, right?: Right): Promise<SchoolClass> {
  const own = await findOwnClass(tx, player, true);
  if (!own) throw new HttpError(409, say("errors.noClass"));
  if (right && !hasRight(own.rights, right)) throw new HttpError(403, say("errors.needsRight", { right }));
  return own.schoolClass;
}

export async function findClass(tx: Tx, id: number, lock = false): Promise<SchoolClass> {
  const { rows } = await tx.query<SchoolClass>(`SELECT * FROM classes WHERE id = $1${lock ? " FOR UPDATE" : ""}`, [id]);
  if (!rows[0]) throw new HttpError(404, say("errors.unknownClass"));
  return rows[0];
}

export const findMember = (members: Member[], username: string): Member => {
  const member = members.find((m) => m.username.toLowerCase() === username.toLowerCase());
  if (!member) throw new HttpError(404, say("errors.notInYourClass"));
  return member;
};

/** What the menu needs to know. */
export async function classOf(tx: Db | Tx, userId: number): Promise<{ id: number; name: string } | null> {
  const { rows } = await tx.query<{ id: number; name: string }>("SELECT id, name FROM classes JOIN class_members ON class_id = id WHERE user_id = $1", [userId]);
  return rows[0] ?? null;
}

/** Closes the player's application and gives them back their kubors. */
export async function closeApplication(tx: Tx, player: Player): Promise<boolean> {
  const { rowCount } = await tx.query("DELETE FROM class_applications WHERE user_id = $1", [player.user_id]);
  if (rowCount) await change(tx, player.user_id, { gold: APPLICATION_COST }, "class:refund");
  return Boolean(rowCount);
}

/** Removes the player from their class. The last person to leave dissolves it. */
export async function leaveClass(tx: Tx, player: Player): Promise<void> {
  const schoolClass = await ownClass(tx, player);
  const others = (await readMembers(tx, schoolClass.id)).filter((m) => m.user_id !== player.user_id);
  if (others.length === 0) {
    await tx.query("DELETE FROM classes WHERE id = $1", [schoolClass.id]);
    return;
  }
  if (!others.some((m) => m.rights.includes("delegate"))) throw new HttpError(409, say("errors.lastDelegateLeaving"));
  await tx.query("DELETE FROM class_members WHERE user_id = $1", [player.user_id]);
  if (raceAt().running) await tx.query("UPDATE players SET no_class_until = $2 WHERE user_id = $1", [player.user_id, new Date(Date.now() + LEAVING_DELAY_DAYS * DAY_MS)]);
  await log(tx, schoolClass.id, player, "left");
}

/** Before deleting an account: the class keeps a delegate, the oldest member failing that. */
export async function forgetMember(tx: Tx, player: Player): Promise<void> {
  const own = await findOwnClass(tx, player, true);
  if (!own) return;
  const others = (await readMembers(tx, own.schoolClass.id)).filter((m) => m.user_id !== player.user_id);
  if (others.length > 0 && !others.some((m) => m.rights.includes("delegate"))) {
    await tx.query("UPDATE class_members SET rights = array_append(rights, 'delegate') WHERE user_id = $1", [others[0].user_id]);
  }
  await leaveClass(tx, player);
}
