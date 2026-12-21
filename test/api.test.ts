import type { FastifyInstance } from "fastify";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Game, maxCol } from "../src/engine/game.ts";
import { encodeChoice, encodeDrop, encodeUse } from "../src/engine/replay.ts";
import { brew } from "../src/server/alchemy.ts";
import { buildApp } from "../src/server/app.ts";
import { connect, migrate, transaction, type Db } from "../src/server/db.ts";
import { matchRecipe, recipes, type Recipe } from "../src/server/recipes.ts";
import { change, lockPlayer, type Quantities } from "../src/server/wallet.ts";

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
function finishedGame(play: any, use = false) {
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
async function expectBalancedLedger() {
  const { rows } = await db.query(`
    WITH owned AS (
      SELECT user_id, item, quantity FROM inventory_items
      UNION ALL SELECT user_id, 'gold', gold FROM players
      UNION ALL SELECT user_id, 'tokens', tokens FROM players
      UNION ALL SELECT user_id, 'xp', xp FROM players
    ), logged AS (SELECT user_id, item, sum(delta) AS total FROM ledger GROUP BY user_id, item)
    SELECT * FROM owned FULL JOIN logged USING (user_id, item) WHERE coalesce(quantity, 0) <> coalesce(total, 0)`);
  expect(rows).toEqual([]);
}
const give = (items: Quantities) => transaction(db, (tx) => change(tx, 1, items, "test"));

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
    const half = Math.floor(expected.actions.length / 2);
    const first = await call("POST", `/api/plays/${play.id}/actions`, { from: 0, actions: expected.actions.slice(0, half) });
    expect(first.body.status).toBe("active");
    const last = await call("POST", `/api/plays/${play.id}/actions`, { from: half, actions: expected.actions.slice(half) });
    expect(last.body).toMatchObject({ status: "finished", score: expected.score, level: expected.level });

    const profile = await client()("GET", "/api/players/altus");
    expect(profile.body).toMatchObject({ username: "Altus", games: 1, best: expected.score });
    expect(profile.body.recent[0]).toMatchObject({ score: expected.score, place: "Grande Place" });
    expect(JSON.stringify(profile.body)).not.toContain("example.org");
  });

  it("n'accepte pas de score fourni par le navigateur", async () => {
    const call = await player();
    const { body: play } = await call("POST", "/api/plays");
    await call("POST", `/api/plays/${play.id}/actions`, { from: 0, actions: "A", score: 999999 });
    expect((await call("GET", "/api/players/altus")).body.best).toBeNull();
  });

  it("supporte un envoi répété, même après la fin", async () => {
    const call = await player();
    const { body: play } = await call("POST", "/api/plays");
    const { actions, score } = finishedGame(play);
    const send = () => call("POST", `/api/plays/${play.id}/actions`, { from: 0, actions });
    const answers = await Promise.all([send(), send(), send()]);
    for (const a of answers) expect(a).toMatchObject({ status: 200, body: { status: "finished", score } });
    expect((await call("GET", "/api/players/altus")).body.games).toBe(1);
  });

  it("refuse les coups interdits, les trous et les historiques différents", async () => {
    const call = await player();
    const { body: play } = await call("POST", "/api/plays");
    const send = async (from: number, actions: string) => (await call("POST", `/api/plays/${play.id}/actions`, { from, actions })).status;
    expect(await send(0, "F")).toBe(422);
    expect(await send(3, "A")).toBe(409);
    expect(await send(0, "AB")).toBe(200);
    expect(await send(0, "BB")).toBe(409);
    expect(await send(0, "ABC")).toBe(200);
    expect((await call("GET", "/api/me")).body.activePlay.actions).toBe("ABC");
  });

  it("refuse des coups ajoutés après la fin de la partie", async () => {
    const call = await player();
    const { body: play } = await call("POST", "/api/plays");
    const { actions } = finishedGame(play);
    expect((await call("POST", `/api/plays/${play.id}/actions`, { from: 0, actions: actions + "A" })).status).toBe(422);
  });

  it("interdit de toucher à la partie d'un autre joueur", async () => {
    const { body: play } = await (await player())("POST", "/api/plays");
    const other = await player("Bafa");
    expect((await other("POST", `/api/plays/${play.id}/actions`, { from: 0, actions: "A" })).status).toBe(404);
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

describe("gains", () => {
  it("donne les gains une seule fois, même si la fin est envoyée trois fois à la fois", async () => {
    const call = await player();
    const { body: play } = await call("POST", "/api/plays");
    const { actions } = finishedGame(play);
    const send = () => call("POST", `/api/plays/${play.id}/actions`, { from: 0, actions });
    const answers = await Promise.all([send(), send(), send()]);
    const { gains } = answers[0].body;
    for (const a of answers) expect(a.body.gains).toEqual(gains);
    const { body: me } = await call("GET", "/api/me");
    expect(me).toMatchObject({ gold: gains.gold, xp: gains.xp });
    const won = Object.values<number>(gains.items).reduce((a, b) => a + b, 0);
    expect(won).toBeGreaterThanOrEqual(6); // 6 éléments au premier niveau, plus les trouvailles
    const { items } = (await call("GET", "/api/inventory")).body;
    expect(Object.values<number>(items).reduce((a, b) => a + b, 0)).toBe(6 + won);
    await expectBalancedLedger();
  });

  it("ne fait gagner que des éléments débloqués pendant la partie", async () => {
    const call = await player();
    const { body: play } = await call("POST", "/api/plays");
    const { actions, level } = finishedGame(play);
    const { body } = await call("POST", `/api/plays/${play.id}/actions`, { from: 0, actions });
    const unlocked = play.config.chain.slice(0, level).map((id: number) => `Elt(${id})`);
    for (const item of Object.keys(body.gains.items).filter((i) => i.startsWith("Elt"))) expect(unlocked).toContain(item);
  });

  it("propose trois recettes au passage de niveau et n'en donne qu'une", async () => {
    const call = await player();
    expect((await call("POST", "/api/grade", { recipe: null })).status).toBe(409);
    await give({ xp: 79 });
    const { body: play } = await call("POST", "/api/plays");
    await call("POST", `/api/plays/${play.id}/actions`, { from: 0, actions: finishedGame(play).actions });
    const before = (await call("GET", "/api/me")).body;
    expect(before.gradeChoice).toHaveLength(3);
    expect((await call("POST", "/api/grade", { recipe: "ctoken" })).status).toBe(422);
    const recipe = before.gradeChoice[1].id;
    const answers = await Promise.all([1, 2].map(() => call("POST", "/api/grade", { recipe })));
    expect(answers.map((a) => a.status).sort()).toEqual([200, 409]);
    expect((await call("GET", "/api/me")).body).toMatchObject({ grade: 1, gradeName: "Aspirant", xp: before.xp - 80, gradeChoice: null });
    expect((await call("GET", "/api/grimoire")).body.recipes.map((r: Recipe) => r.id).sort()).toEqual(["feuila", recipe].sort());
    await expectBalancedLedger();
  });
});

describe("ceinture", () => {
  it("range un objet possédé, jouable, et en un seul exemplaire", async () => {
    const call = await player();
    const put = async (position: number, item: string | null) => (await call("POST", "/api/belt", { position, item })).status;
    expect(await put(0, "Alchimoth")).toBe(409);
    await give({ "Alchimoth": 3, "PolarBomb": 1, "Stamp": 1 });
    expect(await put(0, "Alchimoth")).toBe(200);
    expect(await put(0, "Stamp")).toBe(422);
    expect(await put(0, "Inconnu")).toBe(422);
    expect(await put(1, "PolarBomb")).toBe(409); // une seule poche au départ
    await db.query("UPDATE players SET belt_size = 3");
    expect(await put(1, "Alchimoth")).toBe(409);
    expect(await put(1, "PolarBomb")).toBe(200);
    expect(await put(2, "PolarBomb")).toBe(409);
    expect((await call("POST", "/api/belt", { position: 0, item: null })).body.belt).toEqual([null, "PolarBomb", null]);
  });

  it("consomme l'objet utilisé et rend celui qui ne sert pas", async () => {
    const call = await player();
    await give({ Alchimoth: 2 });
    await call("POST", "/api/belt", { position: 0, item: "Alchimoth" });
    const stock = async () => (await call("GET", "/api/inventory")).body.items.Alchimoth;

    const { body: first } = await call("POST", "/api/plays");
    expect(first.config.belt).toEqual(["Alchimoth"]);
    expect(await stock()).toBe(1);
    await call("POST", `/api/plays/${first.id}/abandon`);
    expect(await stock()).toBe(2);

    const { body: second } = await call("POST", "/api/plays");
    await call("POST", `/api/plays/${second.id}/actions`, { from: 0, actions: finishedGame(second, true).actions });
    const won = (await db.query("SELECT gains FROM plays WHERE id = $1", [second.id])).rows[0].gains.items.Alchimoth ?? 0;
    expect(await stock()).toBe(1 + won);
    await expectBalancedLedger();
  });
});

describe("chaudron", () => {
  const cauldron = (call: any, ingredients: Quantities) => call("POST", "/api/cauldron", { ingredients });

  it("ne laisse aucune variable de l'archive dans les descriptions", () => {
    expect(recipes.filter((r) => /::/.test(r.description + r.flavor + r.name)).map((r) => r.id)).toEqual([]);
  });

  it("réussit la première recette avec la dotation de départ", async () => {
    const call = await player();
    const { status, body } = await cauldron(call, { "Elt(0)": 2, "Elt(1)": 2, "Elt(3)": 2 });
    expect(status).toBe(200);
    expect(body).toMatchObject({ success: true, recipe: "Chlorophyzzz", confiscated: false, result: { items: { "Elt(4)": 1 } } });
    expect((await call("GET", "/api/inventory")).body.items).toEqual({ "Elt(4)": 1 });
    const { body: grimoire } = await call("GET", "/api/grimoire");
    expect(grimoire).toMatchObject({ total: 269, recipes: [{ id: "feuila", category: "Élémentaire", uses: 1 }] });
    expect(grimoire.ranks[0]).toMatchObject({ category: "Élémentaire", points: 1, level: 0 });
    await expectBalancedLedger();
  });

  it("explose et garde les ingrédients si le mélange est faux", async () => {
    const call = await player();
    expect((await cauldron(call, { "Elt(0)": 2, "Elt(1)": 2, "Elt(3)": 1 })).body).toEqual({ success: false });
    expect((await call("GET", "/api/inventory")).body.items).toEqual({ "Elt(3)": 1 });
    await expectBalancedLedger();
  });

  it("refuse des ingrédients absents, sans rien consommer", async () => {
    const call = await player();
    expect((await cauldron(call, { "Elt(0)": 2, "Elt(5)": 1 })).status).toBe(409);
    expect((await cauldron(call, { gold: 1 })).status).toBe(422);
    expect((await cauldron(call, { "Elt(0)": -2 })).status).toBe(400);
    expect((await call("GET", "/api/inventory")).body.items["Elt(0)"]).toBe(2);
  });

  it("ne dépense pas deux fois les mêmes ingrédients", async () => {
    const call = await player();
    const answers = await Promise.all([1, 2, 3].map(() => cauldron(call, { "Elt(0)": 2, "Elt(1)": 2, "Elt(3)": 2 })));
    expect(answers.map((a) => a.status).sort()).toEqual([200, 409, 409]);
    await expectBalancedLedger();
  });

  it("confisque une recette interdite, sauf si le gardien est parti", async () => {
    await player();
    const { needs } = recipes.find((r) => r.id === "ctoken")!;
    const ingredients = Object.fromEntries(needs.map((n) => [n.item, n.quantity]));
    await give(Object.fromEntries(needs.map((n) => [n.item, n.quantity * 2])));
    await db.query("INSERT INTO player_recipes (user_id, recipe, known) VALUES (1, 'ctoken', true)");
    const run = () => transaction(db, async (tx) => brew(tx, await lockPlayer(tx, 1, 2), ingredients));
    const tokens = async () => (await db.query("SELECT tokens FROM players")).rows[0].tokens;
    expect(await run()).toMatchObject({ success: true, confiscated: true });
    expect(await tokens()).toBe(2);
    await db.query("UPDATE players SET keeper_away_until = now() + interval '1 hour'");
    expect(await run()).toMatchObject({ success: true, confiscated: false });
    expect(await tokens()).toBe(7);
    await expectBalancedLedger();
  });

  it("vend une recette au hasard contre un pyram", async () => {
    const call = await player();
    expect((await call("POST", "/api/recipes/random")).status).toBe(200);
    expect((await call("GET", "/api/grimoire")).body.recipes).toHaveLength(2);
    expect((await call("GET", "/api/me")).body.tokens).toBe(1);
    await call("POST", "/api/recipes/random");
    expect((await call("POST", "/api/recipes/random")).status).toBe(409);
    await expectBalancedLedger();
  });

  /** Ingrédients exacts, avec un élément au choix absent du reste de la recette. */
  function ingredientsOf(recipe: Recipe): Quantities {
    const items = Object.fromEntries(recipe.needs.map((n) => [n.item, n.quantity]));
    if (items.Joker) {
      delete items.Joker;
      items[["Elt(26)", "Elt(27)"].find((e) => !items[e])!] = 1;
    }
    return items;
  }

  it("connaît les 269 recettes", () => expect(recipes).toHaveLength(269));

  it("aucun mélange ne correspond à deux recettes", () => {
    for (const recipe of recipes) {
      expect(recipes.filter((r) => matchRecipe(r, ingredientsOf(recipe))).map((r) => r.id)).toEqual([recipe.id]);
    }
  });

  it.each(recipes.map((r) => [r.id, r] as const))("recette %s : réussite, résultat donné, puis explosion s'il manque un ingrédient", async (id, recipe) => {
    await db.query("DELETE FROM ledger; DELETE FROM users; INSERT INTO users (username, email) VALUES ('Test', 't@example.org')");
    const userId = (await db.query("INSERT INTO players (user_id, tokens, tokens_refilled_on) SELECT id, 0, now() FROM users RETURNING user_id")).rows[0].user_id;
    const ingredients = ingredientsOf(recipe);
    await transaction(db, async (tx) => {
      await change(tx, userId, ingredients, "test");
      await tx.query("INSERT INTO player_recipes (user_id, recipe, known) VALUES ($1, $2, true)", [userId, id]);
      await tx.query("UPDATE players SET keeper_away_until = now() + interval '1 hour'");
      expect(await brew(tx, await lockPlayer(tx, userId, 0), ingredients)).toMatchObject({ success: true, recipe: recipe.name, confiscated: false });
    });
    const owned = (await db.query("SELECT item, quantity FROM inventory_items WHERE quantity > 0")).rows;
    const { rows: [after] } = await db.query("SELECT gold, tokens, face, keeper_away_until > now() AS away FROM players");
    const perks = (await db.query("SELECT kind, name, quantity FROM forum_perks")).rows;
    const { result } = recipe;
    switch (result.type) {
      case "add": {
        const item = result.item === "Destroyer(null)" ? Object.keys(ingredients).at(-1)!.replace("Elt", "Destroyer") : result.item;
        expect(owned).toEqual([{ item, quantity: result.quantity }]);
        break;
      }
      case "win": expect(after).toMatchObject({ gold: result.gold, tokens: result.tokens }); break;
      case "face": expect(after.face).toHaveLength(27); break;
      case "spirit": expect((await db.query("SELECT effect FROM player_effects WHERE expires_at > now()")).rows).toEqual([{ effect: result.effect }]); break;
      case "smiley": expect(perks).toEqual([{ kind: "smiley", name: result.name, quantity: result.quantity }]); break;
      case "color": expect(perks).toMatchObject([{ kind: "color", name: result.name }]); break;
      case "keeper": expect(after.away).toBe(true); break;
      case "kaboom": break;
    }

    // Un ingrédient de moins : le mélange ne donne plus cette recette.
    const [item] = Object.keys(ingredients);
    const short = { ...ingredients, [item]: ingredients[item] - 1 };
    if (!short[item]) delete short[item];
    if (Object.keys(short).length) {
      await transaction(db, async (tx) => {
        await change(tx, userId, short, "test");
        expect(await brew(tx, await lockPlayer(tx, userId, 0), short, () => 1)).toEqual({ success: false });
      });
    }
    await expectBalancedLedger();
  });
});
