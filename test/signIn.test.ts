/** Sign-in by Eternaltwin, against a small server that answers as it does. Its answers were copied from the real one. */
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { firstFreeName, gameName } from "../server/src/accounts.ts";
import { loadConfig } from "../server/src/config.ts";
import { transaction } from "../server/src/db.ts";
import { connectEternaltwin } from "../server/src/eternaltwin.ts";
import { count } from "../server/src/counters.ts";
import { buildCatalog, sendStatistics } from "../server/src/statistics.ts";
import { app, client, config, db, expectBalancedLedger, origin, player, restart } from "./server.ts";

const ALICE = "7fc3c864-f379-4e08-8357-9804d3834161";
const BOB = "366908f4-653f-4c04-8c33-26e547e6947b";
const TOPIC = "ef956899-4366-44fd-a916-5bdcbfb6827d";
const ELSEWHERE = "0f956899-4366-44fd-a916-5bdcbfb6827d";
const AT = "2026-12-28T20:56:23.429Z";
const names = new Map<string, string>();
/** What the provider was asked, and what it must refuse. */
let asked: { path: string; authorization?: string; body: any }[] = [];
let down = false;
/** Permission to write on the forum, that a player may untick. */
let mayWrite = true;
let revoked = false;
let provider: Server;

const read = async (request: IncomingMessage) => {
  let body = "";
  for await (const chunk of request) body += chunk;
  return body ? JSON.parse(body) : null;
};
const user = (id: string) => ({ type: "User", id, display_name: { current: { value: names.get(id) } } });

beforeAll(async () => {
  provider = createServer(async (request, response) => {
    const { pathname: path } = new URL(request.url!, "http://x");
    const { authorization } = request.headers;
    const body = await read(request);
    asked.push({ path, authorization, body });
    const answer = (status: number, value?: object) => response.writeHead(status, { "content-type": "application/json" }).end(value && JSON.stringify(value));
    if (down) return answer(503, {});
    // A code is « code- » and the member it stands for.
    if (path === "/oauth/token") return body.code.startsWith("code-") ? answer(200, { token_type: "Bearer", access_token: body.code.slice(5), expires_in: 7776000 }) : answer(401, { code: "Q1010" });
    if (revoked && authorization?.startsWith("Bearer ")) return answer(401, {});
    if (path === "/api/v1/auth/self") return answer(200, { type: "AccessToken", user: user(authorization!.slice(7)), scopes: { base: true, forum_write: mayWrite } });
    if (path.startsWith("/api/v1/users/")) return answer(200, user(path.split("/")[4]));
    if (path === "/api/v1/activity/stats") return answer(200, { items: [] });
    if (path.startsWith("/api/v1/activity/")) return answer(204);
    const writes = request.method === "POST";
    if (path === "/api/v1/forum/sections/na_main") {
      if (writes) return body.title === "Muet" ? answer(403, {}) : answer(200, { id: TOPIC });
      return answer(200, {
        id: "s1", self: { can_create_thread: Boolean(authorization) },
        threads: { count: 21, items: [{ id: TOPIC, title: "Bienvenue", is_pinned: true, is_locked: false, posts: { count: 13 }, last_post: { ctime: AT, author: { user: user(ALICE) } } }] },
      });
    }
    if (path === `/api/v1/forum/threads/${TOPIC}` || path === `/api/v1/forum/threads/${ELSEWHERE}`) {
      if (writes) return answer(200, {});
      const post = (number: number, last: object) => ({ id: `p${number}`, number, ctime: AT, author: { user: user(ALICE) }, revisions: { last } });
      return answer(200, {
        id: TOPIC, title: "Bienvenue", section: { key: path.endsWith(TOPIC) ? "na_main" : "autre" }, self: { can_post: Boolean(authorization) },
        posts: { count: 13, items: [post(1, { content: { html: "<strong>Salut</strong>" }, moderation: null }), post(2, { content: null, moderation: null })] },
      });
    }
    return answer(404, {});
  });
  await new Promise<void>((resolve) => provider.listen(0, "127.0.0.1", resolve));
});
afterAll(() => provider.close());
beforeEach(async () => {
  names.set(ALICE, "Alice").set(BOB, "Bob");
  down = false;
  mayWrite = true;
  revoked = false;
  config.eternaltwin = { uri: "https://eternaltwin.example", api: `http://127.0.0.1:${(provider.address() as AddressInfo).port}`, clientId: "naturalchimie@clients", clientSecret: "secret", forumSection: "na_main" };
  await restart();
  asked = [];
});

/** Follows the whole path as a browser would, up to the return to the game. */
async function signIn(id: string, sponsor?: string) {
  const start = await app.inject({ method: "POST", url: "/api/auth/start", headers: { origin }, payload: sponsor ? { sponsor } : {} });
  expect(start.statusCode).toBe(200);
  const state = new URL(start.json().url).searchParams.get("state")!;
  return comeBack(`state=${state}&code=code-${id}`, start.cookies[0].value);
}
async function comeBack(query: string, attempt = "") {
  const response = await app.inject({ url: `/api/auth/callback?${query}`, headers: { cookie: `attempt=${attempt}` } });
  const session = response.cookies.find((cookie) => cookie.name === "session")?.value;
  const me = async () => app.inject({ url: "/api/me", headers: { cookie: `session=${session}` } });
  return { to: response.headers.location, session, me };
}
const notify = (event: string, id: string, credentials = "eternaltwin.dev:secret") =>
  app.inject({ method: "POST", url: "/api/auth/events", headers: { authorization: `Basic ${Buffer.from(credentials).toString("base64")}` }, payload: { event, id: BOB, time: "2026-12-28T20:00:00.000Z", user: { type: "User", id } } });

describe("connexion par Eternaltwin", () => {
  it("envoie le joueur se connecter, en demandant de pouvoir écrire sur le forum", async () => {
    const start = await app.inject({ method: "POST", url: "/api/auth/start", headers: { origin }, payload: {} });
    const url = new URL(start.json().url);
    expect(url.origin + url.pathname).toBe("https://eternaltwin.example/oauth/authorize");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ response_type: "code", client_id: "naturalchimie@clients", redirect_uri: `${origin}/api/auth/callback`, scope: "forum:write" });
    expect(start.cookies[0]).toMatchObject({ httpOnly: true, sameSite: "Lax" });
    expect(start.body).not.toContain("secret");
  });

  it("crée le compte au premier retour, puis le retrouve", async () => {
    const first = await signIn(ALICE);
    expect(first.to).toBe(`${origin}/`);
    expect((await first.me()).json()).toMatchObject({ username: "Alice", tokens: 2, faceChosen: false });
    expect(asked[0]).toMatchObject({ path: "/oauth/token", authorization: `Basic ${Buffer.from("naturalchimie@clients:secret").toString("base64")}`, body: { grant_type: "authorization_code" } });
    const again = await signIn(ALICE);
    expect((await again.me()).json().username).toBe("Alice");
    expect((await db.query("SELECT provider, subject, password_hash FROM identities")).rows).toEqual([{ provider: "eternaltwin", subject: ALICE, password_hash: null }]);
    await expectBalancedLedger();
  });

  it("refuse un retour que ce navigateur n'a pas demandé", async () => {
    const failed = `${origin}/?connexion=echec`;
    expect(await comeBack(`state=x&code=code-${ALICE}`)).toMatchObject({ to: failed, session: undefined });
    expect(await comeBack(`state=x&code=code-${ALICE}`, "y.")).toMatchObject({ to: failed, session: undefined });
    expect(await comeBack(`code=code-${ALICE}`, "y.")).toMatchObject({ to: failed, session: undefined });
    expect(await comeBack("state=y&code=inventé", "y.")).toMatchObject({ to: failed, session: undefined });
    expect(await comeBack("state=y&error=access_denied", "y.")).toMatchObject({ to: `${origin}/?connexion=refus`, session: undefined });
    expect(await comeBack(`state=y&code=${"x".repeat(5000)}`, "y.")).toMatchObject({ to: failed, session: undefined });
    down = true;
    expect(await comeBack(`state=y&code=code-${ALICE}`, "y.")).toMatchObject({ to: failed, session: undefined });
    expect((await db.query("SELECT FROM users")).rowCount).toBe(0);
    expect((await app.inject({ method: "POST", url: "/api/auth/start", headers: { origin: "https://ailleurs.example" }, payload: {} })).statusCode).toBe(403);
  });

  it("adapte les noms d'ailleurs et ne prend celui de personne", async () => {
    expect(["Zoé la Fée", "  a ", "錬金術師", "x".repeat(40), "-_-", "L'Élu"].map(gameName)).toEqual(["Zoe-la-Fee", "Alchimiste", "Alchimiste", "x".repeat(20), "Alchimiste", "L-Elu"]);
    const seen: string[] = [];
    await firstFreeName("x".repeat(20), async (name) => (seen.push(name), seen.length === 3 ? name : null));
    expect(seen).toEqual(["x".repeat(20), "x".repeat(19) + "2", "x".repeat(19) + "3"]);
    await player("alice");
    const second = await signIn(ALICE);
    expect((await second.me()).json().username).toBe("Alice2");
    // The same number stays at the next visit, and even once the name is free.
    await db.query("DELETE FROM users WHERE username = 'alice'");
    expect((await (await signIn(ALICE)).me()).json().username).toBe("Alice2");
  });

  it("prend un autre nom quand quelqu'un prend le même au même instant", async () => {
    await signIn(ALICE);
    names.set(ALICE, "Carla");
    const other = await db.connect();
    await other.query("BEGIN; INSERT INTO users (username) VALUES ('carla')");
    const notified = notify("UserUpdated", ALICE);
    await new Promise((resolve) => setTimeout(resolve, 200));
    await other.query("COMMIT");
    other.release();
    expect((await notified).statusCode).toBe(204);
    expect((await db.query("SELECT username FROM users ORDER BY id")).rows.map((r) => r.username)).toEqual(["Carla2", "carla"]);
  });

  it("garde le parrain pendant le détour", async () => {
    await player("Marraine");
    await signIn(ALICE, "marraine");
    expect((await db.query("SELECT u.username FROM players p JOIN users u ON u.id = p.sponsor_id")).rows).toEqual([{ username: "Marraine" }]);
    expect((await app.inject({ method: "POST", url: "/api/auth/start", headers: { origin }, payload: { sponsor: "Personne" } })).statusCode).toBe(404);
  });

  it("suit les nouvelles du compte, si elles viennent bien d'Eternaltwin", async () => {
    const alice = await signIn(ALICE);
    names.set(ALICE, "Alice d'Azur");
    for (const credentials of ["eternaltwin.dev:faux", "secret", "eternaltwin.dev:", "autre:secret"]) expect((await notify("UserUpdated", ALICE, credentials)).statusCode).toBe(401);
    expect((await notify("UserUpdated", ALICE)).statusCode).toBe(204);
    expect((await alice.me()).json().username).toBe("Alice-d-Azur");
    expect((await notify("UserUpdated", BOB)).statusCode).toBe(204);
    expect((await notify("EventToCome", ALICE)).statusCode).toBe(204);
    expect((await alice.me()).statusCode).toBe(200);
    // While Eternaltwin does not answer, the event stays to be received.
    down = true;
    expect((await notify("UserUpdated", ALICE)).statusCode).toBe(500);
    down = false;
    for (const event of ["UserAccessRevoked", "UserDeleted", "UserDisabled"]) {
      const session = await signIn(ALICE);
      expect((await notify(event, ALICE)).statusCode).toBe(204);
      expect((await session.me()).statusCode).toBe(401);
    }
  });

  it("supprime le compte, et ses statistiques là-bas", async () => {
    const { session } = await signIn(ALICE);
    const remove = (username: string) => app.inject({ method: "DELETE", url: "/api/me", headers: { origin, cookie: `session=${session}` }, payload: { username } });
    expect((await remove("Bob")).statusCode).toBe(403);
    down = true; // the account goes even then
    expect((await remove("ALICE")).statusCode).toBe(204);
    expect(asked.at(-1)!.path).toBe(`/api/v1/activity/users/${ALICE}`);
    expect((await db.query("SELECT FROM users")).rowCount).toBe(0);
  });

  const forumOf = (session: string | undefined) => async (method: "GET" | "POST", path = "", payload?: object) => {
    const response = await app.inject({ method, url: `/api/community${path}`, headers: { origin, cookie: `session=${session}` }, payload });
    return { status: response.statusCode, body: response.body && response.json() };
  };
  const lastAuthorization = () => asked.at(-1)!.authorization;

  it("lit et écrit sur le forum d'Eternaltwin, au nom du joueur", async () => {
    const forum = forumOf((await signIn(ALICE)).session);
    expect((await forum("GET")).body).toEqual({
      url: "https://eternaltwin.example/forum/sections/s1", writing: "yes", page: 1, pages: 2,
      topics: [{ id: TOPIC, title: "Bienvenue", pinned: true, locked: false, answers: 12, lastAuthor: "Alice", lastAt: AT }],
    });
    expect(lastAuthorization()).toBe(`Bearer ${ALICE}`);
    expect((await forum("GET", `/${TOPIC}`)).body).toEqual({
      id: TOPIC, title: "Bienvenue", url: `https://eternaltwin.example/forum/threads/${TOPIC}`, writing: "yes", page: 2, pages: 2,
      posts: [
        { id: "p1", url: "https://eternaltwin.example/p/1", author: "Alice", at: AT, html: "<strong>Salut</strong>" },
        { id: "p2", url: "https://eternaltwin.example/p/2", author: "Alice", at: AT, html: null },
      ],
    });
    expect((await forum("POST", "", { title: "Bonjour", body: "À **tous**" })).body).toEqual({ id: TOPIC });
    expect(asked.at(-1)).toMatchObject({ path: "/api/v1/forum/sections/na_main", authorization: `Bearer ${ALICE}`, body: { title: "Bonjour", body: "À **tous**" } });
    expect((await forum("POST", `/${TOPIC}`, { body: "Merci" })).status).toBeLessThan(300);
    expect(asked.at(-1)).toMatchObject({ path: `/api/v1/forum/threads/${TOPIC}`, authorization: `Bearer ${ALICE}`, body: { body: "Merci" } });
    // The refusals of Eternaltwin, the other games' sections, and addresses that are not topics.
    expect((await forum("POST", "", { title: "Muet", body: "a" })).status).toBe(403);
    expect((await forum("GET", `/${ELSEWHERE}`)).status).toBe(404);
    expect((await forum("GET", "/..%2F..%2Fusers")).status).toBe(400);
    down = true;
    expect((await forum("GET")).status).toBe(502);
    expect((await forumOf("")("GET")).status).toBe(401);
  });

  it("laisse lire sans écrire celui qui ne l'a pas permis, ou plus", async () => {
    mayWrite = false;
    const reader = forumOf((await signIn(BOB)).session);
    expect((await reader("GET")).body.writing).toBe("signIn");
    expect(lastAuthorization()).toBeUndefined();
    asked = [];
    expect((await reader("POST", `/${TOPIC}`, { body: "Bonjour" })).status).toBe(403);
    expect(asked).toEqual([]);
    mayWrite = true;
    const writer = forumOf((await signIn(ALICE)).session);
    revoked = true;
    expect((await writer("GET")).body.writing).toBe("signIn");
    expect((await db.query("SELECT FROM identities WHERE access_token IS NOT NULL")).rowCount).toBe(0);
  });

  it("garde le jeton chiffré, lié à son joueur, et l'oublie quand l'accès est retiré", async () => {
    const forum = forumOf((await signIn(ALICE)).session);
    const other = forumOf((await signIn(BOB)).session);
    const tokens = async () => (await db.query<{ access_token: string | null }>("SELECT access_token FROM identities ORDER BY user_id")).rows.map((row) => row.access_token);
    const [sealed] = await tokens();
    expect(Buffer.from(sealed!, "base64").toString("latin1")).not.toContain(ALICE);
    // Copied to another player's row, it does not open.
    await db.query("UPDATE identities SET access_token = $1 WHERE subject = $2", [sealed, BOB]);
    expect((await other("GET")).body.writing).toBe("signIn");
    expect((await forum("GET")).body.writing).toBe("yes");
    await notify("UserAccessRevoked", ALICE);
    expect((await tokens())[0]).toBeNull();
  });
});

describe("statistiques envoyées à Eternaltwin", () => {
  it("décrit chaque compteur dans ses limites", () => {
    const { stats } = buildCatalog();
    expect(stats.length).toBeGreaterThan(50);
    expect(stats.length).toBeLessThanOrEqual(500);
    for (const { key, name, goals } of stats) {
      expect(key).toMatch(/^[\w.-]{1,64}$/);
      for (const texts of [name, ...goals.map((g) => g.title)]) {
        expect(Object.keys(texts).sort()).toEqual(["de-DE", "en-US", "es-SP", "fr-FR"]);
        // Plain texts: nothing left to fill in, nothing doubled.
        for (const text of Object.values(texts)) expect(text).toMatch(/^(?!.*'')[^{}<>]{1,100}$/);
      }
    }
  });

  it("envoie les totaux de ceux qui ont changé, et d'eux seuls", async () => {
    const eternaltwin = connectEternaltwin(config.eternaltwin!, origin);
    await player("Sans-lien");
    await signIn(ALICE);
    await signIn(BOB);
    const sent = async () => {
      asked = [];
      await sendStatistics(db, eternaltwin);
      return asked.map(({ body }) => body.items);
    };
    await transaction(db, async (tx) => { await count(tx, 1, { quest: 3 }); await count(tx, 2, { quest: 2 }); });
    const [[first]] = await sent();
    expect(first).toMatchObject({ user_id: ALICE, stats: { quest: 2 } });
    await db.query("UPDATE counters SET changed_at = now() - interval '1 minute'");
    expect(await sent()).toEqual([]);
    await transaction(db, (tx) => count(tx, 3, { quest: 5 }));
    expect(await sent()).toEqual([[{ user_id: BOB, stats: expect.objectContaining({ quest: 5 }) }]]);
    // A counter that no longer exists must not have the whole batch refused; and everything goes again once a day.
    await db.query("UPDATE counters SET changed_at = now() - interval '1 minute'");
    await db.query("INSERT INTO counters (user_id, counter, value) VALUES (2, 'disparu', 1)");
    expect(await sent()).toEqual([]);
    await db.query("UPDATE identities SET statistics_sent_at = now() - interval '25 hours' WHERE user_id = 2");
    expect(await sent()).toEqual([[{ user_id: ALICE, stats: expect.not.objectContaining({ disparu: 1 }) }]]);
    down = true;
    await transaction(db, (tx) => count(tx, 3, { quest: 1 }));
    await expect(sent()).rejects.toThrow("503");
    down = false;
    expect(await sent()).toEqual([[{ user_id: BOB, stats: expect.objectContaining({ quest: 6 }) }]]);
  });
});

describe("configuration de la connexion", () => {
  const base = { DATABASE_URL: "postgres://x" };
  const provider = { ETERNALTWIN_URI: "https://eternaltwin.org", OAUTH_CLIENT_ID: "a", OAUTH_CLIENT_SECRET: "b" };

  it("refuse un serveur où personne ne pourrait entrer, et les mots de passe en production", () => {
    expect(() => loadConfig(base)).toThrow("OAUTH_CLIENT_ID");
    expect(() => loadConfig({ ...base, ...provider, NODE_ENV: "production", PASSWORD_LOGIN: "1" })).toThrow("development only");
    expect(loadConfig({ ...base, ...provider, NODE_ENV: "production" })).toMatchObject({ passwords: false, eternaltwin: { api: "https://eternaltwin.org", forumSection: "na_main" } });
    expect(loadConfig({ ...base, PASSWORD_LOGIN: "1" })).toMatchObject({ passwords: true, eternaltwin: null });
  });

  it("n'ouvre aucune entrée par mot de passe sans ce réglage", async () => {
    config.passwords = false;
    await restart();
    expect((await client()("POST", "/api/auth/register", { username: "Altus", password: "un mot de passe long" })).status).toBe(404);
    config.passwords = true;
  });
});
