/** Serveur et base de données neufs, partagés par les tests de l'API. */
import type { FastifyInstance } from "fastify";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, expect } from "vitest";
import { Game, maxCol } from "../src/engine/game.ts";
import { encodeChoice, encodeDrop, encodeUse } from "../src/engine/replay.ts";
import { buildApp } from "../src/server/app.ts";
import { connect, migrate, transaction, type Db } from "../src/server/db.ts";
import type { Quantities } from "../src/quantities.ts";
import { change } from "../src/server/wallet.ts";

// Sans cela, le résultat des tests dépendrait de la fête du moment.
process.env.SEASON ??= "none";
const adminUrl = process.env.TEST_DATABASE_URL;
if (!adminUrl) throw new Error("TEST_DATABASE_URL est obligatoire pour les tests du serveur.");

const dbName = `naturalchimie_test_${process.pid}_${Date.now()}`;
const testUrl = Object.assign(new URL(adminUrl), { pathname: `/${dbName}` }).href;
export const origin = "http://localhost:3000";
export let db: Db;
export let app: FastifyInstance;

async function admin(sql: string) {
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  await client.query(sql);
  await client.end();
}

beforeAll(async () => {
  await admin(`CREATE DATABASE ${dbName}`);
  db = connect(testUrl);
  await migrate(db);
  await migrate(db); // une seconde migration ne doit rien faire
});
afterAll(async () => {
  await db.end();
  await admin(`DROP DATABASE ${dbName}`);
});
beforeEach(async () => {
  await db.query("TRUNCATE users, classes, races, cups, topics, editions RESTART IDENTITY CASCADE");
  await app?.close();
  // Une application neuve remet aussi à zéro les limites de tentatives.
  await restart();
});
export const restart = async () => {
  app = await build();
};
const build = () => buildApp(db, { databaseUrl: testUrl, host: "", port: 0, origin, dailyTokens: 2, trustProxy: false, adminMode: true, log: false });

export type Method = "GET" | "POST" | "DELETE";
export function client() {
  let cookie = "";
  return async (method: Method, url: string, payload?: object, headers = {}) => {
    const response = await app.inject({ method, url, payload, headers: { origin, cookie, ...headers } });
    const set = response.cookies[0];
    if (set) cookie = `${set.name}=${set.value}`;
    return { status: response.statusCode, body: response.body ? response.json() : null, cookie: set };
  };
}
export const password = "un mot de passe long";
/** Inscrit un joueur, qui se retrouve au début du prologue. */
export async function newPlayer(username = "Altus") {
  const call = client();
  const { status } = await call("POST", "/api/auth/register", { username, email: `${username}@example.org`, password });
  expect(status).toBe(201);
  return call;
}

/** Inscrit un joueur et lui fait sauter le prologue. */
export async function player(username = "Altus") {
  const call = await newPlayer(username);
  const { rows: [{ id }] } = await db.query("SELECT id FROM users WHERE username = $1", [username]);
  await db.query("DELETE FROM player_quests WHERE user_id = $1", [id]);
  await db.query("UPDATE players SET place_id = 'agoraa' WHERE user_id = $1", [id]);
  await db.query("INSERT INTO quests_done (user_id, quest, last_day) SELECT $1, unnest(ARRAY['first', 'bours', 'grim', 'siflex']), current_date", [id]);
  await db.query("INSERT INTO belongings (user_id, item) SELECT $1, unnest(ARRAY['goplay', 'welcom', 'book', 'papote', 'siflex']) ON CONFLICT DO NOTHING", [id]);
  await db.query("INSERT INTO player_recipes (user_id, recipe, known) VALUES ($1, 'feuila', true)", [id]);
  return call;
}
export type Call = Awaited<ReturnType<typeof player>>;

/** Joue une partie complète comme le ferait le navigateur. */
export function finishedGame(play: any, use = false) {
  const game = new Game(play.config, play.seed);
  let actions = "";
  if (use) {
    game.use(0);
    actions += encodeUse(0);
  }
  for (let i = 0; !game.state.over; i++) {
    const { choice, current } = game.state;
    if (choice) {
      game.choose(choice.options[0]);
      actions += encodeChoice(choice.options[0]);
      continue;
    }
    const rotation = current.length === 1 ? 0 : (i * 3) % 4;
    const drop = { rotation, col: (i * 5) % (maxCol(current, rotation) + 1) };
    game.drop(drop);
    actions += encodeDrop(drop);
  }
  return { actions, score: game.state.score, level: game.state.level };
}

/** La somme du journal doit toujours redonner ce que possède le joueur. */
export async function expectBalancedLedger() {
  const { rows } = await db.query(`
    WITH owned AS (
      SELECT user_id, item, quantity FROM inventory_items
      UNION ALL SELECT user_id, 'gold', gold FROM players
      UNION ALL SELECT user_id, 'tokens', tokens FROM players
      UNION ALL SELECT user_id, 'xp', xp FROM players
      UNION ALL SELECT user_id, 'reputation:' || school, points FROM reputations
    ), logged AS (SELECT user_id, item, sum(delta) AS total FROM ledger GROUP BY user_id, item)
    SELECT * FROM owned FULL JOIN logged USING (user_id, item) WHERE coalesce(quantity, 0) <> coalesce(total, 0)`);
  expect(rows).toEqual([]);
}
export const give = (items: Quantities) => transaction(db, (tx) => change(tx, 1, items, "test"));

/** Place le joueur 1 où le test en a besoin. */
export const put = (values: { place_id?: string; school?: string; grade?: number; energy?: number }) =>
  Promise.all(Object.entries(values).map(([column, value]) => db.query(`UPDATE players SET ${column} = $1 WHERE user_id = 1`, [value])));
