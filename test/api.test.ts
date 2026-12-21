import type { FastifyInstance } from "fastify";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Game, maxCol } from "../src/engine/game.ts";
import { encodeDrop } from "../src/engine/replay.ts";
import { buildApp } from "../src/server/app.ts";
import { connect, migrate, type Db } from "../src/server/db.ts";

const adminUrl = process.env.TEST_DATABASE_URL;
if (!adminUrl) throw new Error("TEST_DATABASE_URL est obligatoire pour les tests du serveur.");

const dbName = `naturalchimie_test_${process.pid}`;
const testUrl = Object.assign(new URL(adminUrl), { pathname: `/${dbName}` }).href;
const origin = "http://localhost:3000";
let db: Db;
let app: FastifyInstance;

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
  await db.query("TRUNCATE users RESTART IDENTITY CASCADE");
  await app?.close();
  // Une application neuve remet aussi à zéro les limites de tentatives.
  app = await buildApp(db, { databaseUrl: testUrl, host: "", port: 0, origin, dailyTokens: 2, trustProxy: false });
});

type Method = "GET" | "POST" | "DELETE";
function client() {
  let cookie = "";
  return async (method: Method, url: string, payload?: object, headers = {}) => {
    const response = await app.inject({ method, url, payload, headers: { origin, cookie, ...headers } });
    const set = response.cookies[0];
    if (set) cookie = `${set.name}=${set.value}`;
    return { status: response.statusCode, body: response.body ? response.json() : null, cookie: set };
  };
}
const password = "un mot de passe long";
async function player(username = "Altus") {
  const call = client();
  const { status } = await call("POST", "/api/auth/register", { username, email: `${username}@example.org`, password });
  expect(status).toBe(201);
  return call;
}

/** Joue une partie complète comme le ferait le navigateur. */
function finishedGame(play: any) {
  const game = new Game(play.config, play.seed);
  let drops = "";
  for (let i = 0; !game.state.over; i++) {
    const rotation = (i * 3) % 4;
    const drop = { rotation, col: (i * 5) % (maxCol(rotation) + 1) };
    game.drop(drop);
    drops += encodeDrop(drop);
  }
  return { drops, score: game.state.score, level: game.state.level };
}

describe("comptes", () => {
  it("inscrit, déconnecte et reconnecte un joueur", async () => {
    const call = await player();
    expect((await call("GET", "/api/me")).body).toMatchObject({ username: "Altus", tokens: 2, activePlay: null });
    expect((await call("POST", "/api/auth/logout")).status).toBe(204);
    expect((await call("GET", "/api/me")).status).toBe(401);
    expect((await call("POST", "/api/auth/login", { login: "ALTUS@example.org", password })).status).toBe(200);
    expect((await call("GET", "/api/me")).status).toBe(200);
  });

  it("invalide la session côté serveur à la déconnexion", async () => {
    const call = await player();
    const login = await call("POST", "/api/auth/login", { login: "altus", password });
    const stolen = `${login.cookie.name}=${login.cookie.value}`;
    await call("POST", "/api/auth/logout");
    expect((await client()("GET", "/api/me", undefined, { cookie: stolen })).status).toBe(401);
  });

  it("protège le cookie et ne stocke ni mot de passe ni jeton en clair", async () => {
    const call = await player();
    const { cookie } = await call("POST", "/api/auth/login", { login: "altus", password });
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: "Lax" });
    const { rows } = await db.query("SELECT password_hash, encode(token_hash, 'hex') AS token FROM identities JOIN sessions USING (user_id)");
    expect(rows[0].password_hash).toMatch(/^\$argon2id\$/);
    expect(JSON.stringify(rows)).not.toContain(cookie.value);
  });

  it("refuse un doublon sans tenir compte des majuscules", async () => {
    await player();
    const again = await client()("POST", "/api/auth/register", { username: "altus", email: "autre@example.org", password });
    expect(again.status).toBe(409);
  });

  it("donne la même réponse pour un compte inconnu et un mauvais mot de passe", async () => {
    await player();
    const wrong = await client()("POST", "/api/auth/login", { login: "altus", password: "mauvais mot de passe" });
    const unknown = await client()("POST", "/api/auth/login", { login: "personne", password });
    expect(wrong.status).toBe(401);
    expect(unknown).toMatchObject({ status: 401, body: wrong.body });
  });

  it("limite les tentatives de connexion", async () => {
    const statuses = [];
    for (let i = 0; i < 11; i++) statuses.push((await client()("POST", "/api/auth/login", { login: "x", password: "y" })).status);
    expect(statuses.slice(0, 10)).toEqual(Array(10).fill(401));
    expect(statuses[10]).toBe(429);
  });

  it("refuse une action venue d'un autre site", async () => {
    const call = await player();
    expect((await call("POST", "/api/plays", undefined, { origin: "https://ailleurs.example" })).status).toBe(403);
  });

  it("exporte puis supprime toutes les données du joueur", async () => {
    const call = await player();
    await call("POST", "/api/plays");
    const { body } = await call("GET", "/api/me/export");
    expect(body.account.email).toBe("Altus@example.org");
    expect(body.plays).toHaveLength(1);
    expect(JSON.stringify(body)).not.toContain("argon2");
    expect((await call("DELETE", "/api/me", { password: "mauvais mot de passe" })).status).toBe(403);
    expect((await call("DELETE", "/api/me", { password })).status).toBe(204);
    for (const table of ["users", "identities", "sessions", "players", "plays"]) {
      expect((await db.query(`SELECT 1 FROM ${table}`)).rowCount).toBe(0);
    }
  });
});

describe("parties", () => {
  it("rejoue la partie et publie le score calculé par le serveur", async () => {
    const call = await player();
    const { body: play } = await call("POST", "/api/plays");
    const expected = finishedGame(play);
    const half = Math.floor(expected.drops.length / 2);
    const first = await call("POST", `/api/plays/${play.id}/drops`, { from: 0, drops: expected.drops.slice(0, half) });
    expect(first.body.status).toBe("active");
    const last = await call("POST", `/api/plays/${play.id}/drops`, { from: half, drops: expected.drops.slice(half) });
    expect(last.body).toMatchObject({ status: "finished", score: expected.score, level: expected.level });

    const profile = await client()("GET", "/api/players/altus");
    expect(profile.body).toMatchObject({ username: "Altus", games: 1, best: expected.score });
    expect(profile.body.recent[0]).toMatchObject({ score: expected.score, place: "Grande Place" });
    expect(JSON.stringify(profile.body)).not.toContain("example.org");
  });

  it("n'accepte pas de score fourni par le navigateur", async () => {
    const call = await player();
    const { body: play } = await call("POST", "/api/plays");
    await call("POST", `/api/plays/${play.id}/drops`, { from: 0, drops: "A", score: 999999 });
    expect((await call("GET", "/api/players/altus")).body.best).toBeNull();
  });

  it("supporte un envoi répété, même après la fin", async () => {
    const call = await player();
    const { body: play } = await call("POST", "/api/plays");
    const { drops, score } = finishedGame(play);
    const send = () => call("POST", `/api/plays/${play.id}/drops`, { from: 0, drops });
    const answers = await Promise.all([send(), send(), send()]);
    for (const a of answers) expect(a).toMatchObject({ status: 200, body: { status: "finished", score } });
    expect((await call("GET", "/api/players/altus")).body.games).toBe(1);
  });

  it("refuse les coups interdits, les trous et les historiques différents", async () => {
    const call = await player();
    const { body: play } = await call("POST", "/api/plays");
    const send = async (from: number, drops: string) => (await call("POST", `/api/plays/${play.id}/drops`, { from, drops })).status;
    expect(await send(0, "F")).toBe(422);
    expect(await send(3, "A")).toBe(409);
    expect(await send(0, "AB")).toBe(200);
    expect(await send(0, "BB")).toBe(409);
    expect(await send(0, "ABC")).toBe(200);
    expect((await call("GET", "/api/me")).body.activePlay.drops).toBe("ABC");
  });

  it("refuse des coups ajoutés après la fin de la partie", async () => {
    const call = await player();
    const { body: play } = await call("POST", "/api/plays");
    const { drops } = finishedGame(play);
    expect((await call("POST", `/api/plays/${play.id}/drops`, { from: 0, drops: drops + "A" })).status).toBe(422);
  });

  it("interdit de toucher à la partie d'un autre joueur", async () => {
    const { body: play } = await (await player())("POST", "/api/plays");
    const other = await player("Bafa");
    expect((await other("POST", `/api/plays/${play.id}/drops`, { from: 0, drops: "A" })).status).toBe(404);
    expect((await other("POST", `/api/plays/${play.id}/abandon`)).status).toBe(404);
  });

  it("débite un seul pyram pour des clics simultanés", async () => {
    const call = await player();
    const answers = await Promise.all([1, 2, 3, 4].map(() => call("POST", "/api/plays")));
    expect(new Set(answers.map((a) => a.body.id)).size).toBe(1);
    expect((await call("GET", "/api/me")).body.tokens).toBe(1);
  });

  it("bloque sans pyram, puis recharge la réserve le lendemain sans la cumuler", async () => {
    const call = await player();
    for (let i = 0; i < 2; i++) {
      const { body } = await call("POST", "/api/plays");
      await call("POST", `/api/plays/${body.id}/abandon`);
    }
    expect((await call("POST", "/api/plays")).status).toBe(409);
    await db.query("UPDATE players SET tokens_refilled_on = tokens_refilled_on - 3");
    expect((await call("GET", "/api/me")).body.tokens).toBe(2);
  });

  it("conserve les pyrams au-delà de la réserve quotidienne", async () => {
    const call = await player();
    await db.query("UPDATE players SET tokens = 7, tokens_refilled_on = tokens_refilled_on - 1");
    expect((await call("GET", "/api/me")).body.tokens).toBe(7);
  });
});
