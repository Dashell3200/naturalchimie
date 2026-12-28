/** What the review of the original sources brought back: Chouettex visits, rankings, contacts, archives. */
import { say } from "@naturalchimie/common/text.ts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cupPlace, cupWeek } from "../server/src/cup.ts";
import { recipes } from "../server/src/recipes.ts";
import { transaction } from "../server/src/db.ts";
import { sendFromGame } from "../server/src/messages.ts";
import { questMoved, remindBeginner } from "../server/src/owl.ts";
import { trocPlace } from "../server/src/troc.ts";
import type { Player } from "../server/src/player.ts";
import { db, expectBalancedLedger, give, player, put, type Call } from "./server.ts";

const THURSDAY = new Date("2027-01-14T12:00:00Z");
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: THURSDAY }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const get = async (call: Call, url: string) => (await call("GET", url)).body;
const visitors = async (call: Call) => (await get(call, "/api/kingdom")).people.map((p: any) => p.id);
const talk = async (call: Call, dialog: string) => (await call("POST", "/api/talk", { dialog })).body.view;
const answer = async (call: Call, choice: string) => (await call("POST", "/api/talk/answer", { choice })).body.view;
const remember = (item: string) => db.query("INSERT INTO belongings (user_id, item) VALUES (1, $1) ON CONFLICT DO NOTHING", [item]);
const place = async () => (await db.query("SELECT place_id FROM players WHERE user_id = 1")).rows[0].place_id;

describe("visites", () => {
  it("place le commissaire là où se joue la coupe", async () => {
    const call = await player();
    await put({ place_id: cupPlace() });
    expect(await visitors(call)).toContain("schoolCup");
    expect(await talk(call, "schoolCup")).toMatchObject({ person: "Commissaire de la Coupe", face: "gucup-normal2" });
    await put({ place_id: "gucaul" });
    expect(await visitors(call)).not.toContain("schoolCup");
  });

  it("relance le jeudi, une fois par semaine, celui qui n'a pas joué la coupe", async () => {
    const call = await player();
    expect(await visitors(call)).not.toContain("cupcall"); // no school, no cup
    await put({ school: "ap", grade: 5 });
    expect(await visitors(call)).toContain("cupcall");
    vi.setSystemTime(new Date("2027-01-15T12:00:00Z"));
    expect(await visitors(call)).not.toContain("cupcall");
    vi.setSystemTime(THURSDAY);
    let view = await talk(call, "cupcall");
    while (view.choices.length) view = await answer(call, view.choices[0].id);
    expect(await visitors(call)).not.toContain("cupcall");
    vi.setSystemTime(new Date("2027-01-21T12:00:00Z"));
    await get(call, "/api/news");
    expect(await visitors(call)).toContain("cupcall");
  });

  it("annonce le courrier, puis se tait", async () => {
    const call = await player();
    await transaction(db, (tx) => sendFromGame(tx, 1, say("events.adPublished.subject"), say("events.adPublished.body")));
    expect(await visitors(call)).toContain("newMsg");
    await talk(call, "newMsg");
    expect(await answer(call, "ok")).toBeNull();
    expect(await visitors(call)).not.toContain("newMsg");
    await transaction(db, (tx) => sendFromGame(tx, 1, say("events.adPublished.subject"), say("events.adPublished.body")));
    await get(call, "/api/messages");
    expect(await visitors(call)).not.toContain("newMsg");
  });

  it("offre une seule potion à celui qui s'épuise", async () => {
    const call = await player();
    await put({ energy: 1 });
    const { body: { ways } } = await call("GET", "/api/kingdom");
    const to = ways.find((w: any) => w.cost === 1 && !w.blocked).id;
    await call("POST", "/api/move", { to });
    expect(await visitors(call)).toContain("helpChx");
    await talk(call, "helpChx");
    expect(await answer(call, "oui")).toMatchObject({ items: { Pa: 1 } });
    await call("POST", "/api/items/use", { item: "Pa" });
    await put({ energy: 1 });
    const back = (await get(call, "/api/kingdom")).ways.find((w: any) => w.cost === 1 && !w.blocked).id;
    await call("POST", "/api/move", { to: back });
    expect(await visitors(call)).not.toContain("helpChx");
    await expectBalancedLedger();
  });

  it("ramène le débutant égaré à la liste d'Altus", async () => {
    const call = await player();
    const play = (quest: string | null) => transaction(db, async (tx) => remindBeginner(tx, (await tx.query<Player>("SELECT * FROM players")).rows[0], quest));
    for (let i = 0; i < 4; i++) await play(null);
    expect(await visitors(call)).not.toContain("callnbtp"); // they have their whistle
    await db.query("DELETE FROM belongings WHERE item = 'siflex'");
    for (let i = 0; i < 4; i++) await play(null);
    expect(await visitors(call)).toContain("callnbtp");
    expect((await talk(call, "callnbtp")).choices).toEqual([{ id: "continue", text: "Continuer" }]);
    await answer(call, "continue");
    expect(await place()).toBe("grenie");
    expect(await visitors(call)).toEqual(expect.arrayContaining(["nbrq"]));
    expect(await visitors(call)).not.toContain("callnbtp");
    await transaction(db, (tx) => questMoved(tx, 1));
    expect(await visitors(call)).not.toContain("nbrq");
    for (let i = 0; i < 4; i++) await play("grim");
    expect(await visitors(call)).toContain("callnbrq");
  });

  it("félicite pour un nouveau rang", async () => {
    const call = await player();
    await remember("nrank");
    let view = await talk(call, "nrank");
    while (view.choices.length) view = await answer(call, view.choices[0].id);
    expect(await visitors(call)).not.toContain("nrank");
  });
});

describe("objets", () => {
  it("brise un Chronium en deux derniers éléments", async () => {
    const call = await player();
    await give({ "Elt(28)": 1 });
    const { body } = await call("POST", "/api/items/use", { item: "Elt(28)" });
    expect(Object.values(body.items as Record<string, number>).reduce((a, b) => a + b, 0)).toBe(2);
    for (const id of Object.keys(body.items)) expect(["Elt(15)", "Elt(19)", "Elt(23)", "Elt(27)"]).toContain(id);
    expect((await call("POST", "/api/items/use", { item: "Elt(28)" })).status).toBe(409);
    await expectBalancedLedger();
  });

  it("échange les courges contre une chouette d'or, pour les seuls maîtres des courges", async () => {
    vi.stubEnv("SEASON", "halow");
    const call = await player();
    await put({ place_id: trocPlace() });
    expect(await visitors(call)).toContain("qpumpkintroc");
    const buy = () => call("POST", "/api/shops/troc/buy", { product: "trocpk", quantity: 1 });
    expect((await buy()).status).toBe(404);
    await db.query("INSERT INTO quests_done (user_id, quest, last_day) VALUES (1, 'pkd', current_date)");
    await db.query("UPDATE players SET face[1] = 9");
    await give({ "Pumpkin(0)": 25, "Pumpkin(1)": 25, "Pumpkin(2)": 19 });
    expect((await buy()).status).toBe(409);
    await give({ "Pumpkin(2)": 1 });
    expect((await buy()).status).toBe(200);
    expect((await get(call, "/api/inventory")).items).toMatchObject({ GodFather: 1, "Pumpkin(0)": 5 });
    expect((await buy()).status).toBe(409);
    await expectBalancedLedger();
  });
});

describe("halo vert", () => {
  it("baigne les lieux jusqu'à la recette qui chasse l'entité", async () => {
    const call = await player();
    await remember("cthulo");
    expect(await get(call, "/api/me")).toMatchObject({ haunted: true });
    await put({ place_id: "gucaul" });
    const { id, needs } = recipes.find((r) => r.result.type === "kaboom")!;
    await db.query("INSERT INTO player_recipes (user_id, recipe, known) VALUES (1, $1, true)", [id]);
    const ingredients = Object.fromEntries(needs.map((n) => [n.item, n.quantity]));
    await give(ingredients);
    expect((await call("POST", "/api/cauldron", { ingredients })).body.result.text).toContain("bannie");
    expect(await get(call, "/api/me")).toMatchObject({ haunted: false });
  });
});

describe("graphique de la coupe", () => {
  it("donne les points de chaque école jour après jour", async () => {
    const call = await player();
    await player("Bella");
    const play = (id: number, school: string, score: number, day: string) =>
      db.query(
        `INSERT INTO plays (user_id, place_id, rules_version, config, seed, status, score, level, ended_at, cup_week, cup_school)
         VALUES ($1, 'agoraa', 1, '{}', 'x', 'finished', $2, 3, $3, $4, $5)`,
        [id, score, new Date(`2027-01-${day}T12:00:00Z`), cupWeek(), school],
      );
    await play(1, "ap", 100, "11");
    await play(1, "ap", 80, "12");
    await play(2, "ap", 300, "13");
    await play(1, "ap", 200, "14");
    const { cup } = await get(call, "/api/news");
    const curve = (trophy: number) => cup.days[trophy].find((c: any) => c.school === "ap").points;
    expect(curve(0)).toEqual([100, 100, 200, 250]); // the average, from Monday to Thursday
    expect(curve(2)).toEqual([100, 100, 400, 500]);
    expect(cup.days[0].find((c: any) => c.school === "gm").points).toEqual([0, 0, 0, 0]);
  });
});

describe("classements", () => {
  const scored = (id: number, score: number, where = "agoraa", at = THURSDAY, mode: string | null = null) =>
    db.query("INSERT INTO plays (user_id, place_id, rules_version, config, seed, status, score, level, ended_at) VALUES ($1, $2, 1, jsonb_build_object('mode', $5::text), 'x', 'finished', $3, 3, $4)", [id, where, score, at, mode]);
  const names = async (call: Call, query: string) => (await get(call, `/api/rankings?${query}`)).scores.map((s: any) => [s.position, s.username, s.score]);

  it("trie par lieu, par période et par groupe", async () => {
    const altus = await player("Altus");
    await player("Bella");
    await player("Carlo");
    await scored(1, 500);
    await scored(1, 900, "gucaul");
    await scored(2, 700);
    await scored(3, 5000, "agoraa", new Date("2027-01-10T12:00:00Z"));
    await scored(3, 90_000, "apcol", THURSDAY, "ice");
    expect(await names(altus, "")).toEqual([[1, "Altus", 900], [2, "Bella", 700]]);
    expect(await names(altus, "place=agoraa")).toEqual([[1, "Bella", 700], [2, "Altus", 500]]);
    expect(await names(altus, "place=agoraa&period=ever")).toEqual([[1, "Carlo", 5000], [2, "Bella", 700], [3, "Altus", 500]]);
    expect(await names(altus, "place=apcol")).toEqual([[1, "Carlo", 90_000]]);
    expect(await names(altus, "among=contacts")).toEqual([[1, "Altus", 900]]);
    await altus("POST", "/api/contacts", { username: "bella", contact: true });
    expect(await names(altus, "among=contacts")).toEqual([[1, "Altus", 900], [2, "Bella", 700]]);
    await db.query("UPDATE players SET school = 'ap' WHERE user_id = 2");
    expect(await names(altus, "among=school")).toEqual([[1, "Altus", 900]]);
    expect((await altus("GET", "/api/rankings?place=nullepart")).status).toBe(400);
  });

  it("ouvre la page du joueur cherché", async () => {
    const altus = await player("Altus");
    await player("Bella");
    await player("Carlo");
    await scored(1, 10);
    await db.query("INSERT INTO users (username, email) SELECT 'Joueur' || n, 'j' || n || '@example.org' FROM generate_series(1, 25) n");
    await db.query("INSERT INTO players (user_id, tokens, tokens_refilled_on) SELECT id, 0, current_date FROM users WHERE username LIKE 'Joueur%'");
    await db.query("INSERT INTO plays (user_id, place_id, rules_version, config, seed, status, score, level, ended_at) SELECT id, 'agoraa', 1, '{}', 'x', 'finished', 1000 + id, 3, $1 FROM users WHERE username LIKE 'Joueur%'", [THURSDAY]);
    const found = await get(altus, "/api/rankings?search=altus");
    expect(found).toMatchObject({ page: 2, pages: 2, missing: null });
    expect(found.scores.at(-1)).toMatchObject({ position: 26, username: "Altus", highlight: true });
    expect(await get(altus, "/api/rankings?search=Bella")).toMatchObject({ page: 1, missing: "Bella" });
    expect((await altus("GET", "/api/rankings?search=Personne")).status).toBe(404);
  });
});

describe("journal", () => {
  it("raconte les coupes passées et garde ses anciens numéros", async () => {
    const call = await player();
    await get(call, "/api/news");
    await db.query("INSERT INTO cups (week, place_id, winners) VALUES ((SELECT max(week) - 1 FROM cups), 'aphall', '{\"average\":\"ap\",\"best\":\"gm\",\"total\":\"gm\"}')");
    const news = await get(call, "/api/news");
    expect(news.news).toMatchObject([{ day: "2027-01-04", text: expect.stringContaining("**Gemini** remporte 2 coupes des écoles et **Audepint** empoche la troisième") }]);
    expect(news.pastCups[0].winners.map((w: any) => w.school)).toEqual(["Audepint", "Gemini", "Gemini"]);
    vi.setSystemTime(new Date("2027-01-16T12:00:00Z"));
    expect((await get(call, "/api/news")).archives).toEqual(["2027-01-16", "2027-01-14"]);
    expect(await get(call, "/api/news?day=2027-01-14")).toMatchObject({ day: "2027-01-14", today: false });
    expect((await call("GET", "/api/news?day=2027-01-15")).status).toBe(404);
  });
});

describe("messagerie et forums", () => {
  it("archive, marque tout comme lu et tient la liste de contacts", async () => {
    const altus = await player("Altus");
    const bella = await player("Bella");
    const send = (body: string) => bella("POST", "/api/messages", { to: "Altus", subject: "Coucou", body });
    expect((await send("Un :)")).status).toBe(204);
    expect((await send("Un :)")).status).toBe(409); // the same text, too fast
    await send("Deux");
    await altus("POST", "/api/messages/1/archive", { archived: true });
    const ids = async (box: string) => (await get(altus, `/api/messages?box=${box}`)).messages.map((m: any) => m.id);
    expect([await ids("inbox"), await ids("archive")]).toEqual([[2], [1]]);
    await altus("POST", "/api/messages/all", { do: "archive" });
    expect([await ids("inbox"), await ids("archive")]).toEqual([[], [2, 1]]);
    expect((await get(altus, "/api/me")).unread).toBe(1); // the first was never read
    await altus("POST", "/api/contacts", { username: "Bella", contact: true });
    expect(await get(altus, "/api/contacts")).toMatchObject([{ username: "Bella" }]);
    await altus("POST", "/api/blocks", { username: "Bella", blocked: true });
    expect(await get(altus, "/api/contacts")).toEqual([]);
    expect((await altus("POST", "/api/contacts", { username: "Altus", contact: true })).status).toBe(409);
  });

  it("colle un timbre, et réserve les smileys du pin's à qui le porte", async () => {
    const call = await player();
    const write = async (body: string) => (await call("POST", "/api/forums/general", { title: "Essai", body })).status;
    expect(await write("Libre :) :pyrules:")).toBe(201);
    expect(await write(":cok:")).toBe(409);
    await remember("chxpin");
    expect(await write(":cok: :cnaz:")).toBe(201);
    expect(await write(":cstamp:")).toBe(409);
    await give({ Stamp: 2 });
    expect(await write(":cstamp:")).toBe(201);
    expect(await get(call, "/api/perks")).toMatchObject({ pin: true, stamps: 1 });
    expect(await write(":) ".repeat(16))).toBe(422);
    await expectBalancedLedger();
  });

  it("signale les discussions à lire, jusqu'à ce qu'on les marque lues", async () => {
    const altus = await player("Altus");
    const bella = await player("Bella");
    vi.useRealTimers(); // the database time is used for reads
    for (const title of ["Un", "Deux"]) await bella("POST", "/api/forums/general", { title, body: "Bonjour" });
    const unread = async () => [(await get(altus, "/api/forums"))[0].unread, (await get(altus, "/api/forums/general")).topics.map((t: any) => t.unread)];
    expect(await unread()).toEqual([2, [true, true]]);
    await get(altus, "/api/topics/1");
    expect(await unread()).toEqual([1, [true, false]]);
    await altus("POST", "/api/forums/general/read");
    expect(await unread()).toEqual([0, [false, false]]);
    await bella("POST", "/api/topics/1", { body: "Du neuf" });
    expect(await unread()).toEqual([1, [true, false]]);
  });
});
