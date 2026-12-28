import { titleName } from "@naturalchimie/common/names.ts";
import { french } from "./french.ts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import help from "../source/client/data/help.json" with { type: "json" };
import { transaction } from "../source/server/src/core/db.ts";
import { composeEdition } from "../source/server/src/models/community/press.ts";
import { changeReputation } from "../source/server/src/models/world/schools.ts";
import { christmasBallPlace, currentSeason } from "../source/server/src/models/world/seasons.ts";
import { count, reach } from "../source/server/src/models/player/counters.ts";
import { db, expectBalancedLedger, finishedGame, give, player, put, type Call } from "./server.ts";

let altus: Call, brena: Call;
beforeEach(async () => {
  altus = await player("Altus");
  brena = await player("Brena");
});
afterEach(() => vi.unstubAllEnvs());
const me = async (call: Call) => (await call("GET", "/api/me")).body;
const counters = async (userId = 1) =>
  Object.fromEntries((await db.query("SELECT counter, value FROM counters WHERE user_id = $1", [userId])).rows.map((r) => [r.counter, r.value]));
/** Talks to someone and gives these answers, in order. */
async function talk(call: Call, dialog: string, answers: string[]) {
  let last = await call("POST", "/api/talk", { dialog });
  for (const choice of answers) {
    expect(last.status).toBe(200);
    last = await call("POST", "/api/talk/answer", { choice });
  }
  return last;
}

describe("Titres", () => {
  it("annonce chaque palier franchi, une seule fois", async () => {
    await transaction(db, (tx) => count(tx, 1, { quest: 14 }));
    expect((await me(altus)).notices).toEqual([]);
    await transaction(db, (tx) => count(tx, 1, { quest: 50 }));
    expect((await me(altus)).notices.map((n: any) => n.text)).toEqual([expect.stringContaining("× 15"), expect.stringContaining("× 60")]);
    expect((await me(altus)).notices).toEqual([]);
  });

  it("ne fait jamais baisser un record", async () => {
    await transaction(db, async (tx) => {
      await reach(tx, 1, "zone", 12);
      await reach(tx, 1, "zone", 9);
    });
    expect(await counters()).toEqual({ zone: 12 });
  });

  it("n'affiche qu'un titre déjà gagné", async () => {
    await transaction(db, (tx) => count(tx, 1, { quest: 20 }));
    expect((await altus("POST", "/api/me/title", { title: "quest:60" })).status).toBe(409);
    expect((await altus("POST", "/api/me/title", { title: "rien:1" })).status).toBe(409);
    expect((await altus("POST", "/api/me/title", { title: "quest:15" })).status).toBe(204);
    const name = french(titleName("quest:15"));
    expect((await brena("GET", "/api/players/Altus")).body).toMatchObject({ title: { id: "quest:15", name }, goals: [{ value: 20, next: 60, won: [{ id: "quest:15", name }] }] });
    expect((await altus("POST", "/api/me/title", { title: null })).status).toBe(204);
    expect((await brena("GET", "/api/players/Altus")).body.title).toBeNull();
  });

  it("affiche la dédicace et la collection sur la page du joueur", async () => {
    const page = async () => (await brena("GET", "/api/players/Altus")).body;
    expect((await page()).dedication).toBeNull();
    expect((await altus("POST", "/api/me/dedication", { text: "  Bonjour à tous  " })).status).toBe(204);
    expect((await page()).dedication).toBe("Bonjour à tous");
    expect((await altus("POST", "/api/me/dedication", { text: "Coucou :carg:" })).status).toBe(409);
    expect((await altus("POST", "/api/me/dedication", { text: "x".repeat(141) })).status).toBe(400);
    // A player barred from speaking no longer shows their dedication and can no longer change it.
    await db.query("UPDATE players SET muted_until = now() + interval '1 day' WHERE user_id = 1");
    expect((await page()).dedication).toBeNull();
    expect((await altus("POST", "/api/me/dedication", { text: "Encore" })).status).toBe(403);
    // Quest marks stay hidden.
    await db.query("INSERT INTO belongings (user_id, item) VALUES (1, 'siflex'), (1, 'welcom'), (1, 'tpap') ON CONFLICT DO NOTHING");
    expect((await page()).collection.map((c: any) => c.id)).toEqual(expect.arrayContaining(["siflex", "tpap"]));
    expect((await page()).collection.map((c: any) => c.id)).not.toContain("welcom");
  });

  it("compte la fortune, les déplacements et les recettes connues", async () => {
    await give({ gold: 6000 });
    await give({ gold: -5000 });
    const target = (await altus("GET", "/api/kingdom")).body.ways.find((w: any) => !w.blocked);
    expect((await altus("POST", "/api/move", { to: target.id })).status).toBeLessThan(300);
    expect(await counters()).toMatchObject({ kubor: expect.any(Number), zone: 2 });
    expect((await counters()).kubor).toBeGreaterThanOrEqual(6000);
  });

  it("compte les objets de la ceinture utilisés pendant une partie", async () => {
    await put({ place_id: "scroad" });
    await give({ "Dynamit(0)": 1 });
    expect((await altus("POST", "/api/belt", { position: 0, item: "Dynamit(0)" })).status).toBe(200);
    const { body: play } = await altus("POST", "/api/plays");
    const { actions } = finishedGame(play, true);
    expect((await altus("POST", `/api/plays/${play.id}/actions`, { from: 0, actions })).status).toBe(200);
    expect(await counters()).toMatchObject({ obj: 1, adyn: 1 });
    await expectBalancedLedger();
  });
});

describe("Chez Surtouffe", () => {
  it("offre le tarif d'accueil une seule fois", async () => {
    await put({ place_id: "enfagu" });
    await give({ gold: 7000 });
    const gold = (await me(altus)).gold;
    expect((await talk(altus, "hair", ["pcomb", "okc", "spc"])).body.view.text).toContain("partiiiii");
    expect((await db.query("SELECT face[8] AS hair FROM players WHERE user_id = 1")).rows).toEqual([{ hair: 5 }]);
    expect((await me(altus)).gold).toBe(gold - 1500);
    await talk(altus, "hair", ["comb", "okb", "spd"]);
    expect((await me(altus)).gold).toBe(gold - 6500);
    expect(await counters()).toMatchObject({ hair: 2 });
    expect((await me(altus)).notices).toEqual([]);
    await expectBalancedLedger();
  });
});

describe("Noël", () => {
  beforeEach(() => vi.stubEnv("SEASON", "xmas"));

  it("dure du 1er décembre au 4 janvier", () => {
    vi.stubEnv("SEASON", "");
    const on = (day: string) => currentSeason(new Date(`${day}T12:00:00Z`));
    expect(["2026-11-30", "2026-12-01", "2026-12-31", "2027-01-04", "2027-01-05"].map(on)).toEqual([null, "xmas", "xmas", "xmas", null]);
    expect(on("2026-10-31")).toBe("halow");
  });

  it("cache les boules de Noël dans un lieu qui change chaque jour", async () => {
    const days = Array.from({ length: 20 }, (_, i) => christmasBallPlace(`2026-12-${i + 10}`));
    expect(new Set(days).size).toBeGreaterThan(5);
    await put({ place_id: christmasBallPlace(), grade: 15 });
    for (const school of ["ap", "jz", "gm", "sk"]) await transaction(db, (tx) => changeReputation(tx, 1, { [school]: 20_000 }, "test"));
    expect(JSON.stringify((await altus("POST", "/api/plays")).body)).toContain("NowelBall");
    expect((await altus("GET", "/api/news")).body.balls).toEqual(expect.any(String));
  });

  it("offre un cadeau par apparence photographiée, puis tire une photo au sort", async () => {
    await put({ place_id: "apvos" });
    const { body } = await talk(altus, "xmas", ["gift", "anc"]);
    expect(body.view).toMatchObject({ items: { Gift: 1 } });
    expect((await altus("GET", "/api/photos")).body).toMatchObject([{ won: false }]);
    expect((await altus("POST", "/api/talk", { dialog: "xmas" })).body.view.choices.map((c: any) => c.id)).toEqual(expect.arrayContaining(["nogift", "picts"]));
    await db.query("UPDATE players SET face[8] = 5 WHERE user_id = 1");
    await talk(altus, "xmas", ["gift", "anc"]);
    expect(await counters()).toMatchObject({ xmph: 2 });

    await transaction(db, (tx) => composeEdition(tx, "2026-12-24"));
    await transaction(db, (tx) => composeEdition(tx, "2026-12-24"));
    const won = (await me(altus)).notices.filter((n: any) => n.items);
    expect(won).toMatchObject([{ items: { SnowBall: 12 }, title: "La photo de Noël du jour !" }]);
    await expectBalancedLedger();
  });

  it("ouvre boules et cadeaux sans jamais rien perdre", async () => {
    await give({ NowelBall: 60, Gift: 60, Choco: 1 });
    for (let i = 0; i < 60; i++) {
      for (const item of ["NowelBall", "Gift"]) {
        const { status, body } = await altus("POST", "/api/items/use", { item });
        expect([status, body.text]).toEqual([200, expect.stringMatching(/\S/)]);
      }
    }
    expect((await altus("POST", "/api/items/use", { item: "Gift" })).status).toBe(409);
    await put({ energy: 0 });
    expect((await altus("POST", "/api/items/use", { item: "Choco" })).status).toBe(200);
    expect(await counters()).toMatchObject({ xmch: 1 });
    await expectBalancedLedger();
  });

  it("transforme en bonhomme de neige", async () => {
    await give({ SnowBall: 3 });
    const throwAt = async (to: string) => (await altus("POST", "/api/items/throw", { to })).status;
    expect(await throwAt("Altus")).toBe(409);
    expect(await throwAt("Personne")).toBe(404);
    const before = (await altus("GET", "/api/players/Brena")).body.avatar;
    expect(await throwAt("Brena")).toBe(200);
    expect(await throwAt("Brena")).toBe(409);
    expect((await db.query("SELECT quantity FROM inventory_items WHERE user_id = 1 AND item = 'SnowBall'")).rows).toEqual([{ quantity: 2 }]);
    expect((await altus("GET", "/api/players/Brena")).body.avatar).not.toBe(before);
    expect((await me(brena)).notices).toEqual([expect.objectContaining({ title: "Plotch !", text: expect.stringContaining("**Altus**") }), { text: expect.stringContaining("bonhomme de neige") }]);
    await db.query("INSERT INTO player_blocks (user_id, blocked_id) VALUES (2, 1)");
    expect(await throwAt("Brena")).toBe(403);
    await expectBalancedLedger();
  });
});

describe("Aide", () => {
  const ids = new Set(help.sections.map((s) => s.id));
  it("ne mène qu'à des pages qui existent", () => {
    expect(help.menu.flatMap((m) => m.pages).filter((p) => !ids.has(p))).toEqual([]);
    for (const [, id] of JSON.stringify(help).matchAll(/\]\(\/aide\/(\w+)\)/g)) expect(ids).toContain(id);
  });
  it("ne garde aucune balise d'origine", () => {
    expect(JSON.stringify(help)).not.toMatch(/<\/?[a-z]|::|&\w+;/i);
  });
});
