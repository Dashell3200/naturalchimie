import { french } from "./french.ts";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { keepers, remarkOn } from "../source/server/src/models/world/keeper.ts";
import { brew } from "../source/server/src/models/world/alchemy.ts";
import { transaction } from "../source/server/src/core/db.ts";
import { openPlaces, places } from "../source/server/src/models/world/places.ts";
import { matchRecipe, recipes, type Recipe } from "../source/server/src/models/world/recipes.ts";
import { prepareGrade } from "../source/server/src/models/player/progress.ts";
import { changeReputation } from "../source/server/src/models/world/schools.ts";
import { openSurprise } from "../source/server/src/models/world/surprises.ts";
import { lockPlayer } from "../source/server/src/controllers/asPlayer.ts";
import type { Quantities } from "@naturalchimie/common/quantities.ts";
import { change } from "../source/server/src/models/player/wallet.ts";
import { client, db, expectBalancedLedger, finishedGame, give, password, player as newPlayer, player, put, restart } from "./server.ts";

describe("comptes", () => {
  it("inscrit, déconnecte et reconnecte un joueur", async () => {
    const call = await player();
    expect((await call("GET", "/api/me")).body).toMatchObject({ username: "Altus", tokens: 2, activePlay: null });
    expect((await call("POST", "/api/auth/logout")).status).toBe(204);
    expect((await call("GET", "/api/me")).status).toBe(401);
    expect((await call("POST", "/api/auth/login", { username: "ALTUS", password })).status).toBe(200);
    expect((await call("GET", "/api/me")).status).toBe(200);
  });

  it("invalide la session côté serveur à la déconnexion", async () => {
    const call = await player();
    const login = await call("POST", "/api/auth/login", { username: "altus", password });
    const stolen = `${login.cookie.name}=${login.cookie.value}`;
    await call("POST", "/api/auth/logout");
    expect((await client()("GET", "/api/me", undefined, { cookie: stolen })).status).toBe(401);
  });

  it("protège le cookie et ne stocke ni mot de passe ni jeton en clair", async () => {
    const call = await player();
    const { cookie } = await call("POST", "/api/auth/login", { username: "altus", password });
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: "Lax" });
    const { rows } = await db.query("SELECT password_hash, encode(token_hash, 'hex') AS token FROM identities JOIN sessions USING (user_id)");
    expect(rows[0].password_hash).toMatch(/^\$argon2id\$/);
    expect(JSON.stringify(rows)).not.toContain(cookie.value);
  });

  it("refuse un doublon sans tenir compte des majuscules", async () => {
    await player();
    const again = await client()("POST", "/api/auth/register", { username: "altus", password });
    expect(again.status).toBe(409);
  });

  it("donne la même réponse pour un compte inconnu et un mauvais mot de passe", async () => {
    await player();
    const wrong = await client()("POST", "/api/auth/login", { username: "altus", password: "mauvais mot de passe" });
    const unknown = await client()("POST", "/api/auth/login", { username: "personne", password });
    expect(wrong.status).toBe(401);
    expect(unknown).toMatchObject({ status: 401, body: wrong.body });
  });

  it("limite les tentatives de connexion", async () => {
    const statuses = [];
    for (let i = 0; i < 11; i++) statuses.push((await client()("POST", "/api/auth/login", { username: "x", password: "y" })).status);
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
    // Every new table that talks about a player must be exported, or excluded here with its reason.
    const LEFT_OUT = [
      "identities", // login secrets
      "conversations", "topic_reads", "forum_reads", // reading position, without content
      "gifts", // pending, visible as soon as delivered
      "class_log", // class history, shared by its members
    ];
    const [, exported] = readFileSync("source/server/src/controllers/profile.ts", "utf8").match(/"\/api\/me\/export"([\s\S]*?)\n  \}\);/)!;
    const { rows: tables } = await db.query<{ table_name: string }>(
      "SELECT DISTINCT conrelid::regclass::text AS table_name FROM pg_constraint WHERE contype = 'f' AND confrelid IN ('users'::regclass, 'players'::regclass)",
    );
    expect(tables.map((t) => t.table_name).filter((name) => !new RegExp(`(?:FROM|JOIN) ${name}\\b`).test(exported)).sort()).toEqual(LEFT_OUT.sort());
    expect(body.plays).toHaveLength(1);
    expect(JSON.stringify(body)).not.toContain("argon2");
    expect((await call("DELETE", "/api/me", { username: "Brena" })).status).toBe(403);
    expect((await call("DELETE", "/api/me", { username: "altus" })).status).toBe(204);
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
    expect(profile.body).toMatchObject({ username: "Altus", elementsWon: expect.any(Number) });
    expect((await db.query("SELECT score, place_id FROM plays WHERE status = 'finished'")).rows).toEqual([{ score: expected.score, place_id: "agoraa" }]);
    expect(JSON.stringify(profile.body)).not.toContain("example.org");
  });

  it("n'accepte pas de score fourni par le navigateur", async () => {
    const call = await player();
    const { body: play } = await call("POST", "/api/plays");
    await call("POST", `/api/plays/${play.id}/actions`, { from: 0, actions: "A", score: 999999 });
    expect((await db.query("SELECT score, status FROM plays")).rows).toEqual([{ score: null, status: "active" }]);
  });

  it("supporte un envoi répété, même après la fin", async () => {
    const call = await player();
    const { body: play } = await call("POST", "/api/plays");
    const { actions, score } = finishedGame(play);
    const send = () => call("POST", `/api/plays/${play.id}/actions`, { from: 0, actions });
    const answers = await Promise.all([send(), send(), send()]);
    for (const a of answers) expect(a).toMatchObject({ status: 200, body: { status: "finished", score } });
    expect((await db.query("SELECT score FROM plays WHERE status = 'finished'")).rows).toEqual([{ score }]);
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
    await put({ school: "ap" });
    const { body: play } = await call("POST", "/api/plays");
    const { actions } = finishedGame(play);
    const send = () => call("POST", `/api/plays/${play.id}/actions`, { from: 0, actions });
    const answers = await Promise.all([send(), send(), send()]);
    const { gains } = answers[0].body;
    for (const a of answers) expect(a.body.gains).toEqual(gains);
    const { body: me } = await call("GET", "/api/me");
    expect(gains.xp).toBeGreaterThan(0);
    expect(me).toMatchObject({ gold: gains.gold, xp: gains.xp });
    const { rows } = await db.query("SELECT school, points FROM reputations");
    expect(rows).toEqual([{ school: "gu", points: gains.reputation.gu }]);
    const won = Object.values<number>(gains.items).reduce((a, b) => a + b, 0);
    expect(won).toBeGreaterThanOrEqual(6); // 6 elements at the first level, plus the finds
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
    await put({ school: "ap" });
    await give({ xp: 79 });
    const { body: play } = await call("POST", "/api/plays");
    await call("POST", `/api/plays/${play.id}/actions`, { from: 0, actions: finishedGame(play).actions });
    const before = (await call("GET", "/api/me")).body;
    expect(before.gradeUp).toMatchObject({ name: "Aspirant", elements: 7, more: 1 });
    expect(before.gradeUp.recipes.map((r: any) => r.category)).toEqual(["elem", "morph", "stupid", "cloth", "object"]);
    expect((await call("POST", "/api/grade", { recipe: "feuila" })).status).toBe(422);
    const recipe = before.gradeUp.recipes[1].id;
    const answers = await Promise.all([1, 2].map(() => call("POST", "/api/grade", { recipe })));
    expect(answers.map((a) => a.status).sort()).toEqual([200, 409]);
    expect((await call("GET", "/api/me")).body).toMatchObject({ grade: 1, gradeName: "Aspirant", xp: before.xp - 80, gradeUp: null });
    expect((await call("GET", "/api/grimoire")).body.recipes.map((r: Recipe) => r.id).sort()).toEqual(["feuila", recipe].sort());
    await expectBalancedLedger();
  });

  it("monte jusqu'à Alchimage, avec une recette d'école aux niveaux 17 et 19", async () => {
    const call = await player();
    await put({ school: "sk", grade: 15 });
    await give({ xp: 6400 + 8150 + 9900 + 11650 });
    const steps = [];
    for (let grade = 16; grade <= 19; grade++) {
      await transaction(db, (tx) => prepareGrade(tx, 1));
      const { gradeUp } = (await call("GET", "/api/me")).body;
      steps.push([gradeUp.name, gradeUp.elements, gradeUp.schoolRecipe !== null]);
      const before = (await call("GET", "/api/grimoire")).body.recipes.map((r: Recipe) => r.name);
      expect((await call("POST", "/api/grade", { recipe: gradeUp.recipes[0].id })).status).toBe(200);
      const names = (await call("GET", "/api/grimoire")).body.recipes.map((r: Recipe) => r.name);
      expect(names).toHaveLength(before.length + (gradeUp.schoolRecipe ? 2 : 1));
      if (gradeUp.schoolRecipe) expect(names).toContain(gradeUp.schoolRecipe);
    }
    expect(steps).toEqual([["Professeur 2e cycle", 23, false], ["Professeur 3e cycle", 24, true], ["Professeur supérieur", 25, false], ["Alchimage", 28, true]]);
    expect((await call("GET", "/api/me")).body).toMatchObject({ grade: 19, xp: 0, xpNeeded: null, gradeUp: null });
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
    expect(await put(1, "PolarBomb")).toBe(409); // only one pocket at the start
    await db.query("UPDATE players SET belt_size = 3");
    expect(await put(1, "Alchimoth")).toBe(409);
    expect(await put(1, "PolarBomb")).toBe(200);
    expect(await put(2, "PolarBomb")).toBe(409);
    expect((await call("POST", "/api/belt", { position: 0, item: null })).body.belt).toEqual([null, "PolarBomb", null]);
  });

  it("consomme l'objet utilisé et rend celui qui ne sert pas", async () => {
    const call = await player();
    await give({ Alchimoth: 2 });
    expect((await call("POST", "/api/plays")).body.config.belt).toEqual([]); // forbidden on the Grande Place
    await call("POST", "/api/plays/1/abandon");
    await db.query("UPDATE players SET tokens = 2");
    await db.query("DELETE FROM ledger WHERE item = 'tokens' AND cause LIKE 'play:%'");
    await put({ place_id: "scroad" });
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
  const player = async () => {
    const call = await newPlayer();
    await put({ place_id: "gucaul" });
    return call;
  };

  it("n'existe que dans la salle des chaudrons", async () => {
    const call = await newPlayer();
    expect((await cauldron(call, { "Elt(0)": 2 })).status).toBe(409);
    expect((await call("GET", "/api/inventory")).body.items["Elt(0)"]).toBe(2);
  });

  it("ne laisse aucune variable de l'archive dans les descriptions", () => {
    expect(recipes.filter((r) => /::/.test(JSON.stringify(french([r.description, r.flavor, r.name])))).map((r) => r.id)).toEqual([]);
  });

  it("réussit la première recette avec la dotation de départ", async () => {
    const call = await player();
    const { status, body } = await cauldron(call, { "Elt(0)": 2, "Elt(1)": 2, "Elt(3)": 2 });
    expect(status).toBe(200);
    expect(body).toMatchObject({ success: true, recipe: "Chlorophyzzz", confiscated: false, result: { items: { "Elt(4)": 1 } } });
    expect((await call("GET", "/api/inventory")).body.items).toEqual({ "Elt(4)": 1 });
    const { body: grimoire } = await call("GET", "/api/grimoire");
    expect(grimoire).toMatchObject({ total: 272, recipes: [{ id: "feuila", category: "Élémentaire", uses: 1 }] });
    expect(grimoire.ranks[0]).toMatchObject({ category: "Élémentaire", points: 1, level: 0 });
    await expectBalancedLedger();
  });

  it("explose et garde les ingrédients si le mélange est faux", async () => {
    const call = await player();
    expect((await cauldron(call, { "Elt(0)": 2, "Elt(1)": 2, "Elt(3)": 1 })).body).toMatchObject({ success: false });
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

  it("montre le gardien de garde, qui commente les recettes et s'absente quand on le chasse", async () => {
    const call = await player();
    const face = async () => (await call("GET", "/api/grimoire")).body.keeper;
    expect(await face()).toMatch(/^cadkeeper[23]$/);
    const { body } = await cauldron(call, { "Elt(0)": 2, "Elt(1)": 2, "Elt(3)": 2 });
    expect(body).toMatchObject({ success: true, wasKnown: true, rankPoint: "elem" });
    const keeper = keepers.find((k) => k.id === "g1")!;
    const said = (outcome: object, roll = 1) => french(remarkOn(keeper, { ...body, ...outcome }, () => roll))?.text ?? null;
    expect(said({})).toBeNull();
    expect(said({}, 0)).toBe(french(keeper.success[0].text));
    expect(said({ success: false }, 0)).toBe(french(keeper.fail.text));
    expect(said({ wasKnown: false })).toBe(french(keeper.luck.text));
    expect(said({ confiscated: true })).toBe(french(keeper.forbidden.text));
    expect(said({ result: { type: "keeper", detail: "umbra" } })).toBe("Eh ! Qu'est-ce que !");
    await db.query("UPDATE players SET keeper_away_until = now() + interval '1 hour'");
    expect(await face()).toBeNull();
    expect((await call("GET", "/api/kingdom")).body.people.map((p: { id: string }) => p.id).filter((id: string) => /^g\d_dialog$/.test(id))).toEqual([]);
    await db.query("UPDATE players SET keeper_away_until = NULL, place_id = 'agoraa'");
    expect(await face()).toBeNull();
  });

  it("vend une recette au hasard chez Chouettex, hors du menu des lieux, contre un pyram", async () => {
    const call = await player();
    expect((await call("GET", "/api/kingdom")).body.shops.map((s: { id: string }) => s.id)).not.toContain("chx");
    expect((await call("POST", "/api/shops/chx/buy", { product: "RandomRecipe", quantity: 1 })).status).toBe(200);
    expect((await call("GET", "/api/grimoire")).body.recipes).toHaveLength(2);
    expect((await call("GET", "/api/me")).body.tokens).toBe(1);
    await expectBalancedLedger();
  });

  /** Exact ingredients, with a chosen element absent from the rest of the recipe. */
  function ingredientsOf(recipe: Recipe): Quantities {
    const items = Object.fromEntries(recipe.needs.map((n) => [n.item, n.quantity]));
    if (items.Joker) {
      delete items.Joker;
      items[["Elt(26)", "Elt(27)"].find((e) => !items[e])!] = 1;
    }
    return items;
  }

  it("connaît les 272 recettes", () => expect(recipes).toHaveLength(272));

  it("aucun mélange ne correspond à deux recettes", () => {
    for (const recipe of recipes) {
      expect(recipes.filter((r) => matchRecipe(r, ingredientsOf(recipe))).map((r) => r.id)).toEqual([recipe.id]);
    }
  });

  it.each(recipes.map((r) => [r.id, r] as const))("recette %s : réussite, résultat donné, puis explosion s'il manque un ingrédient", async (id, recipe) => {
    await db.query("DELETE FROM ledger; DELETE FROM users; INSERT INTO users (username) VALUES ('Test')");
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

    // One ingredient less: the mix no longer gives this recipe.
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

describe("royaume", () => {
  const readKingdom = async (call: any) => (await call("GET", "/api/kingdom")).body;
  const reputation = async (school: string, points: number) =>
    transaction(db, (tx) => changeReputation(tx, 1, { [school]: points }, "test"));

  it("fait payer les déplacements et bloque un joueur épuisé", async () => {
    const call = await player();
    expect(await readKingdom(call)).toMatchObject({ energy: 3, maxEnergy: 3, place: { id: "agoraa", cauldron: false } });
    expect((await call("POST", "/api/move", { to: "kirvie" })).body).toMatchObject({ energy: 2, place: { id: "kirvie" } });
    expect((await call("POST", "/api/move", { to: "gucaul" })).body).toMatchObject({ energy: 2, place: { cauldron: true } });
    await put({ place_id: "agoraa", energy: 0 });
    expect((await call("POST", "/api/move", { to: "kirvie" })).status).toBe(409);
    await db.query("UPDATE players SET tokens_refilled_on = tokens_refilled_on - 1");
    expect((await readKingdom(call)).energy).toBe(3);
  });

  it("traverse plusieurs lieux d'un coup, au prix de tout le trajet", async () => {
    const call = await player();
    const { ways } = await readKingdom(call);
    expect(ways.find((w: any) => w.id === "gucaul")).toMatchObject({ from: "kirvie", cost: 1, blocked: null });
    const far = ways.find((w: any) => !w.blocked && w.cost === 2);
    expect((await call("POST", "/api/move", { to: far.id })).body).toMatchObject({ energy: 1, place: { id: far.id } });
    await put({ place_id: "agoraa", energy: 1 });
    expect((await call("POST", "/api/move", { to: far.id })).status).toBe(409);
    expect((await call("POST", "/api/move", { to: "nulle part" })).status).toBe(409);
    expect(await readKingdom(call)).toMatchObject({ energy: 1, place: { id: "agoraa" } });
    // A closed place is visible, but you cannot go through it.
    const closed = ways.filter((w: any) => w.blocked).map((w: any) => w.id);
    expect(closed.length).toBeGreaterThan(0);
    expect(ways.filter((w: any) => closed.includes(w.from))).toEqual([]);
  });

  it("n'accepte qu'un déplacement avec un seul point, même pour deux clics", async () => {
    const call = await player();
    await put({ energy: 1 });
    const answers = await Promise.all([1, 2].map(() => call("POST", "/api/move", { to: "kirvie" })));
    expect(answers.map((a) => a.status).sort()).toEqual([200, 409]);
  });

  it("ne laisse pas voyager pendant une partie", async () => {
    const call = await player();
    await call("POST", "/api/plays");
    expect((await call("POST", "/api/move", { to: "kirvie" })).status).toBe(409);
    expect((await call("POST", "/api/school/join", { school: "ap" })).status).toBe(409);
  });

  it("ferme les lieux selon la réputation", async () => {
    const call = await player();
    await put({ place_id: "scroad" });
    await reputation("ap", -100);
    const refused = await call("POST", "/api/move", { to: "apvos" });
    expect(refused).toMatchObject({ status: 409, body: { error: expect.stringContaining("Condescendant") } });
    await reputation("ap", 100);
    expect((await call("POST", "/api/move", { to: "apvos" })).status).toBe(200);
  });

  it("inscrit un nouveau aux portes ouvertes, une seule fois", async () => {
    const call = await player();
    expect((await readKingdom(call)).enrolments).toHaveLength(4);
    const answers = await Promise.all([1, 2].map(() => call("POST", "/api/school/join", { school: "jz" })));
    expect(answers.map((a) => a.status).sort()).toEqual([200, 409]);
    expect((await call("GET", "/api/me")).body.school).toBe("Jeezara");
    const { place, reputations } = await readKingdom(call);
    expect(place.id).toBe("jzdoor");
    expect(Object.fromEntries(reputations.map((r: any) => [r.id, r.points]))).toEqual({ gu: 0, ap: 30, jz: 60, gm: 30, sk: -40 });
    await expectBalancedLedger();
  });

  it("fait payer le départ, puis exige d'aller sur place et d'être accepté", async () => {
    const call = await player();
    await call("POST", "/api/school/join", { school: "ap" });
    expect((await call("POST", "/api/school/leave")).status).toBe(409); // not at the Donjon K
    await put({ place_id: "kirvie" });
    expect((await call("POST", "/api/school/leave")).status).toBe(409); // not enough kubors
    expect((await readKingdom(call)).leaving).toEqual({ school: "Audepint", cost: 900 });
    await give({ gold: 1000 });
    expect((await call("POST", "/api/school/leave")).status).toBe(200);
    expect((await call("GET", "/api/me")).body).toMatchObject({ gold: 100, school: null });
    expect((await readKingdom(call)).reputations.find((r: any) => r.id === "ap").points).toBe(51);
    await put({ place_id: "agoraa" });
    expect((await call("POST", "/api/school/join", { school: "jz" })).status).toBe(409);
    await put({ place_id: "gmsch" });
    expect((await call("POST", "/api/school/join", { school: "gm" })).status).toBe(409); // -40 with the opponent
    await put({ place_id: "jzdoor" });
    expect((await call("POST", "/api/school/join", { school: "jz" })).status).toBe(200);
    expect((await readKingdom(call)).reputations.find((r: any) => r.id === "jz").points).toBe(30);
    await expectBalancedLedger();
  });

  it("donne de l'expérience et de la réputation même sans école", async () => {
    const call = await player();
    const { body: play } = await call("POST", "/api/plays");
    const { body } = await call("POST", `/api/plays/${play.id}/actions`, { from: 0, actions: finishedGame(play).actions });
    expect(body.gains.xp).toBeGreaterThan(0);
    expect(body.gains).toMatchObject({ reputation: { gu: 2 } });
    expect((await call("GET", "/api/players/altus")).body).toMatchObject({ school: null, reputations: [{ id: "gu", points: 2, rankName: "Neutre" }, {}, {}, {}, {}] });
  });

  it("refuse de jouer dans un lieu fermé, puis applique son mode", async () => {
    const call = await player();
    await put({ place_id: "apcol" });
    expect((await call("POST", "/api/plays")).status).toBe(409);
    await reputation("ap", 5000);
    expect((await call("POST", "/api/plays")).body.config.mode).toBe("ice");
  });

  it("joue dans tous les lieux ouverts", async () => {
    const call = await player();
    for (const { id, game } of openPlaces) {
      await db.query("UPDATE players SET place_id = $1, tokens = 1, school = 'ap', grade = 15", [id]);
      const { status, body } = await call("POST", "/api/plays");
      if (status === 201) {
        expect(body.config.chain.slice(8)).toEqual(game.chain);
        expect(finishedGame(body).actions.length).toBeGreaterThan(0);
        await call("POST", `/api/plays/${body.id}/abandon`);
      } else expect(status).toBe(409);
    }
  });

  it("repose au dortoir et avec une potion de vigueur", async () => {
    const call = await player();
    expect((await call("POST", "/api/rest")).status).toBe(409);
    await give({ Pa: 1, Stamp: 1 });
    expect((await call("POST", "/api/items/use", { item: "Pa" })).status).toBe(409); // in great shape
    expect((await call("POST", "/api/items/use", { item: "Stamp" })).status).toBe(422);
    await put({ energy: 0 });
    expect((await call("POST", "/api/items/use", { item: "Pa" })).status).toBe(200);
    expect((await readKingdom(call)).energy).toBe(3);
    expect((await call("POST", "/api/items/use", { item: "Pa" })).status).toBe(409);
    await put({ energy: 1, school: "gm", place_id: "gmhome" });
    expect((await call("POST", "/api/rest")).body.energy).toBe(3);
    await expectBalancedLedger();
  });

  it("limite un téléporteur à une fois toutes les 4 heures", async () => {
    const call = await player();
    const teleport = async () => (await call("POST", "/api/teleport", { teleporter: "tpgu" })).status;
    expect(await teleport()).toBe(409);
    await db.query("INSERT INTO belongings (user_id, item) VALUES (1, 'tpgu')");
    expect(await teleport()).toBe(200);
    expect(await readKingdom(call)).toMatchObject({ energy: 3, place: { id: "gucaul" }, teleporters: [{ id: "tpgu", readyAt: expect.any(String) }] });
    expect(await teleport()).toBe(409);
    await db.query("UPDATE belongings SET used_at = now() - interval '4 hours'");
    expect(await teleport()).toBe(200);
  });
});

describe("boutiques", () => {
  const buy = (call: any, shop: string, product: string, quantity = 1) => call("POST", `/api/shops/${shop}/buy`, { product, quantity });

  it("vend, limite les achats du jour et refuse un joueur trop pauvre", async () => {
    const call = await player();
    expect((await call("GET", "/api/shops/chxd")).status).toBe(404); // ailleurs
    expect((await buy(call, "ago", "Elt(10)")).status).toBe(409);
    await give({ gold: 5000 });
    const answers = await Promise.all([1, 2, 3].map(() => buy(call, "ago", "Elt(10)")));
    expect(answers.map((a) => a.status).sort()).toEqual([200, 409, 409]);
    expect((await call("GET", "/api/inventory")).body.items["Elt(10)"]).toBe(1);
    expect((await buy(call, "chx", "Pa", 11)).status).toBe(422);
    expect((await buy(call, "chx", "Pa", 10)).body.shop.gold).toBe(5000 - 950 - 1500);
    await db.query("UPDATE purchases SET day = day - 1");
    expect((await buy(call, "ago", "Elt(10)")).status).toBe(200);
    await expectBalancedLedger();
  });

  it("reprend des lots au prix du marchand", async () => {
    const call = await player();
    await give({ "Elt(0)": 8 });
    const { body: shop } = await call("GET", "/api/shops/ago");
    const { lot, gold } = shop.buys.find((b: any) => b.item === "Elt(0)");
    expect(lot).toBe(5);
    const { body } = await call("POST", "/api/shops/ago/sell", { item: "Elt(0)", quantity: 2 });
    expect(body.shop.gold).toBe(gold * 2);
    expect((await call("POST", "/api/shops/ago/sell", { item: "Elt(0)", quantity: 1 })).status).toBe(409);
    await expectBalancedLedger();
  });

  it("ne vend une recette ou une poche qu'une fois", async () => {
    const call = await player();
    await put({ grade: 3 });
    await give({ gold: 50_000, tokens: 10 });
    for (const product of ["cpa", "SlotA", "apa"]) {
      expect((await buy(call, "ago", product)).status).toBe(200);
      expect((await buy(call, "ago", product)).status).toBe(409);
    }
    expect((await call("GET", "/api/inventory")).body.belt).toHaveLength(2);
    expect((await call("GET", "/api/grimoire")).body.recipes.map((r: any) => r.id)).toContain("cpa");
    await expectBalancedLedger();
  });

  it("réserve les articles des écoles et dit ce qui manque", async () => {
    const call = await player();
    await put({ place_id: "aphall" });
    expect((await call("GET", "/api/shops/schap")).status).toBe(409);
    await put({ school: "ap" });
    await give({ tokens: 5 });
    const { body } = await call("GET", "/api/shops/schap");
    expect(body.products.find((p: any) => p.id === "scad").locked).toContain("niveau 2");
    expect((await buy(call, "schap", "scad")).status).toBe(409);
    await put({ grade: 2 });
    await transaction(db, (tx) => changeReputation(tx, 1, { ap: 60 }, "test"));
    expect((await buy(call, "schap", "scad")).status).toBe(200);
  });

  it("chaque boutique s'ouvre et chaque article non spécial peut être livré", async () => {
    vi.stubEnv("SEASON", "halow"); // the Halloween shop is closed the rest of the year
    const call = await player();
    await db.query("UPDATE players SET school = 'ap', grade = 15");
    for (const school of ["gu", "ap", "jz", "gm", "sk"]) await transaction(db, (tx) => changeReputation(tx, 1, { [school]: 20_000 }, "test"));
    await db.query("INSERT INTO recipe_ranks (user_id, category, points) SELECT 1, c, 300 FROM unnest(ARRAY['elem','morph','stupid','cloth','object']) AS c");
    await give({ gold: 5_000_000, tokens: 500 });
    let sold = 0;
    for (const place of places) {
      await put({ place_id: place.id });
      for (const { id, closed } of (await call("GET", "/api/kingdom")).body.shops) {
        expect(closed).toBeNull();
        for (const product of (await call("GET", `/api/shops/${id}`)).body.products) {
          if (product.locked || product.owned || product.left === 0) continue;
          for (const want of product.wants ?? []) await give({ [want.item]: want.quantity });
          const { status, body } = await buy(call, id, product.id);
          expect([place.id, id, product.id, status, body.error]).toEqual([place.id, id, product.id, 200, undefined]);
          sold++;
        }
        if (id === "chx") await db.query("DELETE FROM purchases");
      }
      await restart();
    }
    expect(sold).toBeGreaterThan(80);
    await expectBalancedLedger();
    vi.unstubAllEnvs();
  }, 60_000); // more than a hundred purchases, one by one

  it("ouvre des caisses surprises sans jamais échouer", async () => {
    await player();
    await transaction(db, async (tx) => {
      const me = await lockPlayer(tx, 1, 2);
      for (let i = 0; i < 1500; i++) expect((await openSurprise(tx, me, i % 2)).text).toBeTruthy();
    });
    await expectBalancedLedger();
  });
});
