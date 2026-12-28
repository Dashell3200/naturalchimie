/** Sign-in by Eternaltwin, against a small server that answers as it does. Its answers were copied from the real one. */
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { firstFreeName, gameName } from "../source/server/src/models/player/accounts.ts";
import { loadConfig } from "../source/server/src/core/config.ts";
import { transaction } from "../source/server/src/core/db.ts";
import { connectEternaltwin } from "../source/server/src/core/eternaltwin.ts";
import { count } from "../source/server/src/models/player/counters.ts";
import { buildCatalog, sendStatistics } from "../source/server/src/models/player/statistics.ts";
import { app, client, config, db, expectBalancedLedger, origin, player, restart } from "./server.ts";

const ALICE = "7fc3c864-f379-4e08-8357-9804d3834161";
const BOB = "366908f4-653f-4c04-8c33-26e547e6947b";
const TOPIC = "ef956899-4366-44fd-a916-5bdcbfb6827d";
const ELSEWHERE = "0f956899-4366-44fd-a916-5bdcbfb6827d";
const FORUM = "1f956899-4366-44fd-a916-5bdcbfb6827d";
const ZOE = "28dbb0bf-0fdc-40fe-ae5a-dde193f9fea8";
const AT = "2026-12-28T20:56:23.429Z";
const names = new Map<string, string>();
/** What the provider was asked, and what it must refuse. */
let asked: { path: string; authorization?: string; body: any }[] = [];
let down = false;
/** What the player allows: they may untick any of it. */
/** The game's sub-forums there, with their languages. */
let sections: object[] = [];
const section = (id: string, key: string, display_name: string, order = 0) => ({ id, key, display_name, order, threads: { count: 21 } });
const EVERYTHING = { forum_write: true, messages_write: true, notifications_read: true };
let allowed: Partial<typeof EVERYTHING> = EVERYTHING;
/** Withdrawn since, on Eternaltwin. */
let withdrawn = "";
/** Threads in place of the usual one. */
let inbox: object[] | null = null;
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
    if (path === "/api/v1/auth/self") return answer(200, { type: "AccessToken", user: user(authorization!.slice(7)), scopes: { base: true, ...allowed } });
    if (withdrawn && authorization?.startsWith("Bearer ") && path.startsWith(withdrawn)) return answer(403, { error: "missing scope messages:write" });
    if (path.startsWith("/api/v1/users/")) return answer(200, user(path.split("/")[4]));
    if (path === "/api/v1/activity/stats") return answer(200, { items: [] });
    if (path.startsWith("/api/v1/activity/")) return answer(204);
    const writes = request.method === "POST";
    const ours = { key: "naturalchimie" };
    if (path === "/api/v1/forum/sections/naturalchimie") return answer(200, { children: sections });
    if (path === `/api/v1/forum/sections/${FORUM}` || path === `/api/v1/forum/sections/${ELSEWHERE}`) {
      if (writes) return body.title === "Muet" ? answer(403, {}) : answer(200, { id: TOPIC });
      return answer(200, {
        id: FORUM, display_name: "La marmite", parent: path.endsWith(FORUM) ? ours : { key: "autre" }, self: { can_create_thread: Boolean(authorization) },
        threads: { count: 21, items: [{ id: TOPIC, title: "Bienvenue", is_pinned: true, is_locked: false, posts: { count: 13 }, last_post: { ctime: AT, author: { user: user(ALICE) } } }] },
      });
    }
    const thread = {
      id: TOPIC, title: "Dimanche", last_message_at: AT, self: { is_archived: false, is_pinned: false, unread_count: 2 },
      participants: [{ user: user(ALICE), is_removed: false }, { user: user(ZOE), is_removed: false }, { user: user(BOB), is_removed: true }],
    };
    if (path === "/api/v1/messages/threads" && inbox && !writes) {
      const [offset, limit] = ["offset", "limit"].map((name) => Number(new URL(request.url!, "http://x").searchParams.get(name)));
      return answer(200, { count: inbox.length, items: inbox.slice(offset, offset + limit).map((change) => ({ ...thread, ...change })) });
    }
    if (path === "/api/v1/messages/threads") return writes ? (body.recipients.includes(ZOE) ? answer(409, {}) : answer(200, { thread, refused: body.recipients.slice(1) })) : answer(200, { count: 1, items: [thread] });
    if (path === `/api/v1/messages/threads/${TOPIC}`) {
      if (request.method !== "GET") return answer(request.method === "DELETE" ? 204 : 200, {});
      return answer(200, { thread, can_write: true, messages: [{ number: 1, author: user(ALICE), created_at: AT, html: "<em>Oui</em>" }, { number: 2, author: null, created_at: AT, html: null }] });
    }
    if (path === `/api/v1/messages/threads/${TOPIC}/messages`) return body.body === "Encore" ? answer(429, {}) : answer(200, {});
    if (path === "/api/v1/notifications/summary") return answer(200, { unread_count: 3, unread_thread_count: 1 });
    if (path === "/api/v1/notifications/read") return answer(204);
    if (path === "/api/v1/notifications") {
      const item = { id: TOPIC, actor: user(ZOE), thread: { id: TOPIC, title: "Dimanche" }, target_id: BOB, target_number: 18, count: 3, updated_at: AT, is_read: false };
      return answer(200, { count: 3, items: [{ ...item, kind: "ForumReply" }, { ...item, kind: "Message" }, { ...item, kind: "FromTheFuture" }] });
    }
    if (path === `/api/v1/forum/threads/${TOPIC}` || path === `/api/v1/forum/threads/${ELSEWHERE}`) {
      if (writes) return answer(200, {});
      const post = (number: number, last: object) => ({ id: `p${number}`, number, ctime: AT, author: { user: user(ALICE) }, revisions: { last } });
      return answer(200, {
        id: TOPIC, title: "Bienvenue", section: { id: FORUM, display_name: "La marmite", parent: path.endsWith(TOPIC) ? ours : { key: "autre" } }, self: { can_post: Boolean(authorization) },
        posts: { count: 13, items: [post(1, { content: { html: "<strong>Salut</strong>" }, moderation: null }), post(2, { content: null, moderation: null })] },
      });
    }
    return answer(404, {});
  });
  await new Promise<void>((resolve) => provider.listen(0, "127.0.0.1", resolve));
});
afterAll(() => provider.close());
beforeEach(async () => {
  names.set(ALICE, "Alice").set(BOB, "Bob").set(ZOE, "Zoé !");
  down = false;
  allowed = EVERYTHING;
  withdrawn = "";
  inbox = null;
  revoked = false;
  config.eternaltwin = { uri: "https://eternaltwin.example", api: `http://127.0.0.1:${(provider.address() as AddressInfo).port}`, clientId: "naturalchimie@clients", clientSecret: "secret", forumCategory: "naturalchimie" };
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
  it("envoie le joueur se connecter, en demandant ce que le jeu fera en son nom", async () => {
    const start = await app.inject({ method: "POST", url: "/api/auth/start", headers: { origin }, payload: {} });
    const url = new URL(start.json().url);
    expect(url.origin + url.pathname).toBe("https://eternaltwin.example/oauth/authorize");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ response_type: "code", client_id: "naturalchimie@clients", redirect_uri: `${origin}/api/auth/callback`, scope: "forum:write messages:write notifications:read" });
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

  /** Calls the game as the browser of this session. */
  const browserOf = (session: string | undefined) => async (method: "GET" | "POST" | "DELETE", url: string, payload?: object) => {
    const response = await app.inject({ method, url, headers: { origin, cookie: `session=${session}` }, payload });
    return { status: response.statusCode, body: response.body && response.json() };
  };
  const enter = async (id: string) => browserOf((await signIn(id)).session);
  const asAlice = { authorization: `Bearer ${ALICE}` };

  it("lit et écrit sur les sous-forums d'Eternaltwin, au nom du joueur", async () => {
    const alice = await enter(ALICE);
    sections = [section(ELSEWHERE, "na_help", "Un peu d'aide", 1), section(FORUM, "na_talk_en", "La marmite")];
    expect((await alice("GET", "/api/community")).body).toEqual([{ id: FORUM, name: "La marmite", topics: 21 }, { id: ELSEWHERE, name: "Un peu d'aide", topics: 21 }]);
    expect((await alice("GET", `/api/community/forums/${FORUM}`)).body).toEqual({
      name: "La marmite", url: `https://eternaltwin.example/forum/sections/${FORUM}`, writing: "yes", page: 1, pages: 2,
      topics: [{ id: TOPIC, title: "Bienvenue", pinned: true, locked: false, answers: 12, lastAuthor: "Alice", lastAt: AT }],
    });
    expect(asked.at(-1)).toMatchObject(asAlice);
    expect((await alice("GET", `/api/community/topics/${TOPIC}`)).body).toEqual({
      id: TOPIC, title: "Bienvenue", forum: { id: FORUM, name: "La marmite" }, url: `https://eternaltwin.example/forum/threads/${TOPIC}`, writing: "yes", page: 2, pages: 2,
      posts: [
        { id: "p1", url: "https://eternaltwin.example/p/1", author: "Alice", at: AT, html: "<strong>Salut</strong>" },
        { id: "p2", url: "https://eternaltwin.example/p/2", author: "Alice", at: AT, html: null },
      ],
    });
    expect((await alice("POST", `/api/community/forums/${FORUM}`, { title: "Bonjour", body: "À **tous**" })).body).toEqual({ id: TOPIC });
    expect(asked.at(-1)).toMatchObject({ path: `/api/v1/forum/sections/${FORUM}`, ...asAlice, body: { title: "Bonjour", body: "À **tous**" } });
    expect((await alice("POST", `/api/community/topics/${TOPIC}`, { body: "Merci" })).status).toBeLessThan(300);
    expect(asked.at(-1)).toMatchObject({ path: `/api/v1/forum/threads/${TOPIC}`, ...asAlice, body: { body: "Merci" } });
    // The refusals of Eternaltwin, the other games' sections, and addresses that are not topics.
    expect((await alice("POST", `/api/community/forums/${FORUM}`, { title: "Muet", body: "a" })).status).toBe(403);
    expect((await alice("GET", `/api/community/forums/${ELSEWHERE}`)).status).toBe(404);
    expect((await alice("GET", `/api/community/topics/${ELSEWHERE}`)).status).toBe(404);
    expect((await alice("GET", "/api/community/topics/..%2F..%2Fusers")).status).toBe(400);
    down = true;
    expect((await alice("GET", "/api/community")).status).toBe(502);
    expect((await browserOf("")("GET", "/api/community")).status).toBe(401);
  });

  it("mène chacun aux forums de sa langue, ou à défaut aux anglais", async () => {
    const alice = await enter(ALICE);
    sections = [section("1", "na_talk_fr", "Blabla"), section("2", "na_talk_en", "Talk"), section("3", "na_help_en", "Help", 1), section("4", "na_help_ja", "ヘルプ", 1), section("5", "na_news", "Annonces", 2), section("6", "na_only_fr", "Entre nous", 3)];
    const names = async (language: string) => (await alice("GET", `/api/community?language=${language}`)).body.map((forum: { name: string }) => forum.name);
    expect(await names("fr")).toEqual(["Blabla", "Help", "Annonces", "Entre nous"]);
    expect(await names("ja")).toEqual(["Talk", "ヘルプ", "Annonces"]);
    expect(await names("de")).toEqual(["Talk", "Help", "Annonces"]);
    expect((await alice("GET", "/api/community?language=../x")).status).toBe(400);
  });

  it("montre les fils de messages, et y écrit au nom du joueur", async () => {
    const alice = await enter(ALICE);
    await signIn(BOB);
    const people = [{ name: "Alice", plays: true }, { name: "Zoé !", plays: false }];
    expect((await alice("GET", "/api/mail?folder=archive")).body).toEqual({ allowed: true, page: 1, pages: 1, items: [{ id: TOPIC, title: "Dimanche", people, unread: true, pinned: false, at: AT }] });
    expect((await alice("GET", `/api/threads/${TOPIC}`)).body).toMatchObject({
      people, canWrite: true, url: `https://eternaltwin.example/messages/${TOPIC}`,
      messages: [{ number: 1, author: people[0], html: "<em>Oui</em>" }, { number: 2, author: null, html: null }],
    });
    const changes = () => asked.filter(({ body, path }) => body && path.startsWith("/api/v1/messages")).map(({ path, body }) => [path.slice("/api/v1/messages/threads".length), body]);
    expect(changes()).toEqual([]); // reading alone marks nothing
    await alice("POST", `/api/threads/${TOPIC}/read`, { upTo: 2 });
    await alice("POST", `/api/threads/${TOPIC}/archive`, { archived: true });
    await alice("POST", `/api/threads/${TOPIC}`, { body: "Merci" });
    expect((await alice("POST", "/api/threads", { to: ["bob"], title: "Coucou", body: "Bonjour" })).body).toEqual({ id: TOPIC, refused: [] });
    expect(changes()).toEqual([[`/${TOPIC}`, { read_count: 2 }], [`/${TOPIC}`, { is_archived: true }], [`/${TOPIC}/messages`, { body: "Merci" }], ["", { title: "Coucou", body: "Bonjour", recipients: [BOB] }]]);
    expect((await alice("POST", `/api/threads/${TOPIC}`, { body: "Encore" })).status).toBe(429);
    expect((await alice("DELETE", `/api/threads/${TOPIC}`)).status).toBeLessThan(300);
    expect(asked.at(-1)).toMatchObject({ path: `/api/v1/messages/threads/${TOPIC}`, ...asAlice });
  });

  it("range les lettres du jeu parmi les fils, chacune une seule fois", async () => {
    const alice = await enter(ALICE);
    const at = (day: number) => new Date(Date.UTC(2026, 0, 1) + (day - 1) * 86_400_000).toISOString();
    // One old pinned thread, then one a day from the 40th back to the 1st.
    inbox = [0, ...Array.from({ length: 40 }, (_, i) => 40 - i)].map((day) => ({ title: `J${day}`, last_message_at: at(day), self: { is_archived: false, is_pinned: day === 0, unread_count: 0 } }));
    for (const day of [-5, 1.5, 21.5, 22.5, 50]) await db.query("INSERT INTO letters (user_id, told, created_at) VALUES (1, $1, $2)", [{ subject: { say: `L${day}` }, body: { say: "x" } }, at(day)]);
    const pages = [];
    for (const page of [1, 2, 3, 4]) pages.push((await alice("GET", `/api/mail?page=${page}`)).body.items.map(({ title, people }: any) => (people ? title : title.say)));
    const days = (from: number, to: number) => Array.from({ length: from - to + 1 }, (_, i) => `J${from - i}`);
    expect(pages).toEqual([["J0", "L50", ...days(40, 23), "L22.5", "J22"], ["L21.5", ...days(21, 2)], ["L1.5", "J1", "L-5"], []]);
    allowed = {};
    expect((await (await enter(ALICE))("GET", "/api/mail")).body).toMatchObject({ allowed: false, items: { length: 5 } });
  });

  it("n'écrit ni à soi-même, ni à un inconnu, ni à qui n'en veut pas", async () => {
    const alice = await enter(ALICE);
    const bob = await enter(BOB);
    await signIn(ZOE);
    await player("Sans-lien");
    const write = async (...to: string[]) => (await alice("POST", "/api/threads", { to, title: "Coucou", body: "Bonjour" })).status;
    expect([await write("Alice"), await write("Personne"), await write("Sans-lien"), await write(), await write("Zoe")]).toEqual([409, 404, 409, 400, 409]);
    await bob("POST", "/api/blocks", { username: "Alice", blocked: true });
    expect(await write("Bob")).toBe(409);
    await bob("POST", "/api/blocks", { username: "Alice", blocked: false });
    expect(await write("Bob")).toBe(200);
  });

  it("montre les notifications d'Eternaltwin, sauf celles qu'il ne connaît pas", async () => {
    const alice = await enter(ALICE);
    const shared = { id: TOPIC, actor: { name: "Zoé !", plays: false }, title: "Dimanche", count: 3, at: AT, read: false };
    expect((await alice("GET", "/api/notifications")).body).toEqual({
      allowed: true, page: 1, pages: 1,
      items: [
        { ...shared, kind: "ForumReply", thread: null, url: `https://eternaltwin.example/forum/threads/${TOPIC}?p=2#${BOB}` },
        { ...shared, kind: "Message", thread: TOPIC, url: `https://eternaltwin.example/messages/${TOPIC}` },
      ],
    });
    expect((await alice("GET", "/api/notifications/unread")).body).toEqual({ notifications: 3, threads: 1 });
    expect((await alice("POST", "/api/notifications/read")).status).toBeLessThan(300);
    expect(asked.at(-1)).toMatchObject({ path: "/api/v1/notifications/read", ...asAlice });
  });

  it("se passe de ce que le joueur n'a pas permis, ou ne permet plus", async () => {
    allowed = { messages_write: true };
    const bob = await enter(BOB);
    expect((await bob("GET", `/api/community/forums/${FORUM}`)).body.writing).toBe("signIn");
    expect(asked.at(-1)!.authorization).toBeUndefined();
    asked = [];
    expect((await bob("POST", `/api/community/topics/${TOPIC}`, { body: "Bonjour" })).status).toBe(403);
    expect((await bob("GET", "/api/notifications")).body.allowed).toBe(false);
    expect((await bob("GET", "/api/notifications/unread")).body).toEqual({ notifications: 0, threads: 0 });
    expect(asked).toEqual([]);
    expect((await bob("GET", "/api/mail")).body.allowed).toBe(true);
    withdrawn = "/api/v1/messages";
    expect((await bob("GET", "/api/mail")).body.allowed).toBe(false);
    allowed = EVERYTHING;
    const alice = await enter(ALICE);
    revoked = true;
    expect((await alice("GET", `/api/community/forums/${FORUM}`)).body.writing).toBe("signIn");
    expect((await db.query("SELECT FROM identities WHERE subject = $1 AND access_token IS NOT NULL", [ALICE])).rowCount).toBe(0);
  });

  it("garde le jeton chiffré, lié à son joueur, et l'oublie quand l'accès est retiré", async () => {
    const [alice, bob] = [await enter(ALICE), await enter(BOB)];
    const writing = async (call: typeof alice) => (await call("GET", `/api/community/forums/${FORUM}`)).body.writing;
    const sealedOf = async (id: string) => (await db.query<{ access_token: string | null }>("SELECT access_token FROM identities WHERE subject = $1", [id])).rows[0].access_token;
    const sealed = await sealedOf(ALICE);
    expect(Buffer.from(sealed!, "base64").toString("latin1")).not.toContain(ALICE);
    // Copied to another player's row, it does not open.
    await db.query("UPDATE identities SET access_token = $1 WHERE subject = $2", [sealed, BOB]);
    expect([await writing(bob), await writing(alice)]).toEqual(["signIn", "yes"]);
    await notify("UserAccessRevoked", ALICE);
    expect(await sealedOf(ALICE)).toBeNull();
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
    expect(loadConfig({ ...base, ...provider, NODE_ENV: "production" })).toMatchObject({ passwords: false, eternaltwin: { api: "https://eternaltwin.org", forumCategory: "naturalchimie" } });
    expect(loadConfig({ ...base, PASSWORD_LOGIN: "1" })).toMatchObject({ passwords: true, eternaltwin: null });
  });

  it("n'ouvre aucune entrée par mot de passe sans ce réglage", async () => {
    config.passwords = false;
    await restart();
    expect((await client()("POST", "/api/auth/register", { username: "Altus", password: "un mot de passe long" })).status).toBe(404);
    config.passwords = true;
  });
});
