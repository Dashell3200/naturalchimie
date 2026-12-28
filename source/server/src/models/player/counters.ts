/** Titles won by repeating an action. The names and tiers come from the archive. */
import { counterName, titleName } from "@naturalchimie/common/names.ts";
import { say, type Text } from "@naturalchimie/common/text.ts";
import type { Db, Tx } from "../../core/db.ts";
import { sendGift } from "./gifts.ts";
import { readData } from "../world/items.ts";

type Goal = { id: string; titles: number[] };
export const goals = readData<Goal[]>("titles");
const goalById = new Map(goals.map((g) => [g.id, g]));
/** Participations in the races with each school. A first common title rewards the most loyal one. */
const SAME_SCHOOL = "rssch";
const SCHOOL_RACES = ["rsap", "rsgm", "rsjz", "rssk"];
for (const id of [SAME_SCHOOL, ...SCHOOL_RACES]) if (!goalById.has(id)) throw new Error(`counter without a title: ${id}`);

/** Announces the tiers passed on the next visit. */
async function announce(tx: Tx, userId: number, counter: string, before: number, after: number) {
  for (const at of goalById.get(counter)!.titles) {
    if (at > before && at <= after) await sendGift(tx, [userId], "title", { title: `${counter}:${at}` });
  }
}

/** Raises a counter to this value, without ever lowering it. */
export async function reach(tx: Tx, userId: number, counter: string, value: number): Promise<void> {
  const { rows: [row] } = await tx.query<{ value: number }>("SELECT value FROM counters WHERE user_id = $1 AND counter = $2", [userId, counter]);
  const before = row?.value ?? 0;
  if (value <= before) return;
  await tx.query("INSERT INTO counters (user_id, counter, value) VALUES ($1, $2, $3) ON CONFLICT (user_id, counter) DO UPDATE SET value = excluded.value, changed_at = now()", [userId, counter, value]);
  await announce(tx, userId, counter, before, value);
}

/** Adds to the counters. The player must be locked: for another one, go through `sendGift`. */
export async function count(tx: Tx, userId: number, amounts: Record<string, number>): Promise<void> {
  for (const [counter, n] of Object.entries(amounts)) {
    if (!goalById.has(counter)) throw new Error(`unknown counter: ${counter}`);
    if (n <= 0) continue;
    const { rows: [{ value }] } = await tx.query<{ value: number }>(
      `INSERT INTO counters (user_id, counter, value) VALUES ($1, $2, $3)
       ON CONFLICT (user_id, counter) DO UPDATE SET value = counters.value + excluded.value, changed_at = now() RETURNING value`,
      [userId, counter, n],
    );
    await announce(tx, userId, counter, value - n, value);
    if (SCHOOL_RACES.includes(counter)) await reach(tx, userId, SAME_SCHOOL, value);
  }
}

export function describeTitle(id: string): Text {
  const [counter, at] = id.split(":");
  return say("events.newTitle", { title: titleName(id), counter: counterName(counter), at });
}

/** A player's counters, with the titles won and the next tier. */
export async function readTitles(db: Db | Tx, userId: number) {
  const { rows } = await db.query<{ counter: string; value: number }>("SELECT counter, value FROM counters WHERE user_id = $1", [userId]);
  const values = new Map(rows.map((r) => [r.counter, r.value]));
  return goals.flatMap(({ id, titles }) => {
    const value = values.get(id);
    return value ? [{ name: counterName(id), value, won: titles.filter((at) => at <= value).map((at) => ({ id: `${id}:${at}`, name: titleName(`${id}:${at}`) })), next: titles.find((at) => at > value) ?? null }] : [];
  });
}
