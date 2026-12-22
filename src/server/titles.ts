/** Titres gagnés en répétant une action. Les noms et les paliers viennent de l'archive. */
import type { FastifyInstance } from "fastify";
import { MAX_DEDICATION } from "../community.ts";
import type { Db, Tx } from "./db.ts";
import { HttpError } from "./errors.ts";
import { spendSmileys } from "./forum.ts";
import { readData } from "./items.ts";
import { requireVoice } from "./moderation.ts";
import type { AsPlayer } from "./wallet.ts";

type Goal = { id: string; name: string; titles: { at: number; name: string }[] };
const goals = readData<Goal[]>("titles");
const goalById = new Map(goals.map((g) => [g.id, g]));
/** Participations aux luttes avec chaque école. Un premier titre commun récompense la plus fidèle. */
const SAME_SCHOOL = "rssch";
const SCHOOL_RACES = ["rsap", "rsgm", "rsjz", "rssk"];
for (const id of [SAME_SCHOOL, ...SCHOOL_RACES]) if (!goalById.has(id)) throw new Error(`compteur sans titre : ${id}`);

/** `id` est de la forme « quest:15 ». */
function findTitle(id: string) {
  const [counter, at] = id.split(":");
  const goal = goalById.get(counter);
  const title = goal?.titles.find((t) => t.at === Number(at));
  return goal && title ? { goal, title } : null;
}
export const titleName = (id: string | null) => (id ? findTitle(id)?.title.name ?? null : null);

/** Annonce les paliers franchis à la prochaine visite. */
async function announce(tx: Tx, userId: number, counter: string, before: number, after: number) {
  for (const { at } of goalById.get(counter)!.titles) {
    if (at > before && at <= after) await tx.query("INSERT INTO gifts (user_id, cause, gift) VALUES ($1, 'title', $2)", [userId, { title: `${counter}:${at}` }]);
  }
}

/** Porte un compteur à cette valeur, sans jamais le faire baisser. */
export async function reach(tx: Tx, userId: number, counter: string, value: number): Promise<void> {
  const { rows: [row] } = await tx.query<{ value: number }>("SELECT value FROM counters WHERE user_id = $1 AND counter = $2", [userId, counter]);
  const before = row?.value ?? 0;
  if (value <= before) return;
  await tx.query("INSERT INTO counters (user_id, counter, value) VALUES ($1, $2, $3) ON CONFLICT (user_id, counter) DO UPDATE SET value = excluded.value", [userId, counter, value]);
  await announce(tx, userId, counter, before, value);
}

/** Ajoute aux compteurs. Le joueur doit être verrouillé : pour un autre, passez par `sendGift`. */
export async function count(tx: Tx, userId: number, amounts: Record<string, number>): Promise<void> {
  for (const [counter, n] of Object.entries(amounts)) {
    if (!goalById.has(counter)) throw new Error(`compteur inconnu : ${counter}`);
    if (n <= 0) continue;
    const { rows: [{ value }] } = await tx.query<{ value: number }>(
      `INSERT INTO counters (user_id, counter, value) VALUES ($1, $2, $3)
       ON CONFLICT (user_id, counter) DO UPDATE SET value = counters.value + excluded.value RETURNING value`,
      [userId, counter, n],
    );
    await announce(tx, userId, counter, value - n, value);
    if (SCHOOL_RACES.includes(counter)) await reach(tx, userId, SAME_SCHOOL, value);
  }
}

export function describeTitle(id: string): string {
  const { goal, title } = findTitle(id)!;
  return `Nouveau titre obtenu : **${title.name}** ! (${goal.name} × ${title.at})`;
}

/** Compteurs d'un joueur, avec les titres gagnés et le prochain palier. */
export async function readTitles(db: Db | Tx, userId: number) {
  const { rows } = await db.query<{ counter: string; value: number }>("SELECT counter, value FROM counters WHERE user_id = $1", [userId]);
  const values = new Map(rows.map((r) => [r.counter, r.value]));
  return goals.flatMap(({ id, name, titles }) => {
    const value = values.get(id);
    return value ? [{ name, value, won: titles.filter((t) => t.at <= value).map((t) => ({ id: `${id}:${t.at}`, name: t.name })), next: titles.find((t) => t.at > value)?.at ?? null }] : [];
  });
}

export function registerTitles(app: FastifyInstance, asPlayer: AsPlayer) {
  app.post<{ Body: { title: string | null } }>(
    "/api/me/title",
    { schema: { body: { type: "object", required: ["title"], additionalProperties: false, properties: { title: { type: ["string", "null"], maxLength: 20 } } } } },
    async (request, reply) => {
      const { title } = request.body;
      await asPlayer(request, async (tx, player) => {
        const mine = await readTitles(tx, player.user_id);
        if (title !== null && !mine.some((g) => g.won.some((t) => t.id === title))) throw new HttpError(409, "Vous n'avez pas encore ce titre.");
        await tx.query("UPDATE players SET title = $2 WHERE user_id = $1", [player.user_id, title]);
      });
      return reply.code(204).send();
    },
  );

  app.post<{ Body: { text: string } }>(
    "/api/me/dedication",
    { schema: { body: { type: "object", required: ["text"], additionalProperties: false, properties: { text: { type: "string", maxLength: MAX_DEDICATION } } } } },
    async (request, reply) => {
      const text = request.body.text.trim();
      await asPlayer(request, async (tx, player) => {
        requireVoice(player);
        await spendSmileys(tx, player, text);
        await tx.query("UPDATE players SET dedication = $2 WHERE user_id = $1", [player.user_id, text || null]);
      });
      return reply.code(204).send();
    },
  );
}
