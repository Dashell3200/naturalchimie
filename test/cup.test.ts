import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { School } from "@naturalchimie/common/schools.ts";
import { parisDay } from "../source/server/src/core/calendar.ts";
import { cupPlace, cupWeek, weekStart } from "../source/server/src/models/world/cup.ts";
import { transaction } from "../source/server/src/core/db.ts";
import { elements } from "../source/server/src/models/world/items.ts";
import { openPlaces } from "../source/server/src/models/world/places.ts";
import { changeReputation } from "../source/server/src/models/world/schools.ts";
import { barterDeals, barterPlace } from "../source/server/src/models/world/barter.ts";
import { change } from "../source/server/src/models/player/wallet.ts";
import { db, expectBalancedLedger, finishedGame, give, player, put, type Call } from "./server.ts";

const NOW = new Date("2027-01-13T12:00:00Z"); // a Wednesday
const NEXT_WEEK = new Date("2027-01-18T12:00:00Z");
const WEEK = cupWeek(parisDay(NOW));
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: NOW }));
afterEach(() => void vi.useRealTimers());

const news = async (call: Call) => (await call("GET", "/api/news")).body;
const me = async (call: Call) => (await call("GET", "/api/me")).body;
async function pupil(name: string, school: School, grade = 8) {
  const call = await player(name);
  await db.query("UPDATE players SET school = $2, grade = $3, place_id = $4 WHERE user_id = (SELECT id FROM users WHERE username = $1)", [name, school, grade, cupPlace(WEEK)]);
  // Some cup places require a little reputation.
  const { rows: [{ id }] } = await db.query("SELECT id FROM users WHERE username = $1", [name]);
  await transaction(db, (tx) => changeReputation(tx, id, { ap: 100, gm: 100, jz: 100, sk: 100 }, "test"));
  await db.query("DELETE FROM gifts");
  return call;
}
/** Already finished play, with a chosen score. */
const scored = (username: string, score: number, { week = WEEK as number | null, at = NOW, mode = null as string | null, quest = null as string | null } = {}) =>
  db.query(
    `INSERT INTO plays (user_id, place_id, rules_version, config, seed, status, score, level, ended_at, cup_week, cup_school, quest)
     SELECT user_id, place_id, 1, jsonb_build_object('mode', $5::text), 'x', 'finished', $2, 3, $4, $3, CASE WHEN $3::int IS NULL THEN NULL ELSE school END, $6
     FROM players JOIN users ON id = user_id WHERE username = $1`,
    [username, score, week, at, mode, quest],
  );
async function playOnce(call: Call) {
  const { body: play } = await call("POST", "/api/plays");
  const { actions } = finishedGame(play);
  return { play, result: (await call("POST", `/api/plays/${play.id}/actions`, { from: 0, actions })).body };
}

describe("Coupe des écoles", () => {
  it("change de lieu le lundi à minuit, heure de Paris", () => {
    expect(cupWeek(parisDay(new Date("2027-01-17T22:59:00Z")))).toBe(WEEK);
    expect(cupWeek(parisDay(new Date("2027-01-17T23:01:00Z")))).toBe(WEEK + 1);
    expect(weekStart(WEEK)).toBe("2027-01-11");
    const seen = new Set(Array.from({ length: 200 }, (_, i) => cupPlace(WEEK + i)));
    expect(seen.size).toBeGreaterThan(5);
    for (const id of seen) expect(openPlaces.some((p) => p.id === id && p.event > 0)).toBe(true);
  });

  it("compte la partie jouée au bon endroit, et seulement par un élève de niveau 4", async () => {
    const call = await pupil("Altus", "ap");
    expect((await me(call)).isCup).toBe(true);
    const { play, result } = await playOnce(call);
    expect([play.isCup, result.isCup]).toEqual([true, true]);
    expect(await news(call)).toMatchObject({ cup: { mine: result.score, blocked: null, top: [{ username: "Altus", school: "ap", score: result.score }] } });

    await put({ grade: 3 });
    expect((await me(call)).isCup).toBe(false);
    expect((await news(call)).cup.blocked).toContain("niveau 4");
    await put({ grade: 8, place_id: "agoraa" });
    expect((await me(call)).isCup).toBe(false);
  });

  it("refuse une partie finie la semaine suivante", async () => {
    const call = await pupil("Altus", "ap");
    const { body: play } = await call("POST", "/api/plays");
    vi.setSystemTime(NEXT_WEEK);
    const { body } = await call("POST", `/api/plays/${play.id}/actions`, { from: 0, actions: finishedGame(play).actions });
    expect(body).toMatchObject({ status: "finished", isCup: false });
  });

  it("fait attendre lundi celui qui a changé d'école", async () => {
    const call = await pupil("Altus", "ap");
    await give({ gold: 1000 });
    await put({ place_id: "kirvie" });
    expect((await call("POST", "/api/school/leave")).status).toBe(200);
    await put({ school: "gm" });
    expect((await news(call)).cup.blocked).toContain("lundi");
    vi.setSystemTime(NEXT_WEEK);
    expect((await news(call)).cup.blocked).toBeNull();
  });

  it("remet trois trophées, leurs avantages et la réputation des meilleurs", async () => {
    const altus = await pupil("Altus", "ap");
    const bella = await pupil("Bella", "gm");
    const carlo = await pupil("Carlo", "gm");
    await scored("Altus", 4000);
    await scored("Altus", 100); // only the best score counts
    await scored("Bella", 3000);
    await scored("Carlo", 2000);
    const trophies = Object.fromEntries((await news(altus)).cup.trophies.map((t: any) => [t.id, t]));
    expect(trophies.average.schools[0]).toMatchObject({ school: "ap", points: 4000 });
    expect(trophies.best.schools[0]).toMatchObject({ school: "gm", points: 5000 });
    expect(trophies.total.schools[0]).toMatchObject({ school: "gm", points: 5000 });
    expect(trophies.total.holder).toBeNull();

    const before = [(await me(altus)).maxEnergy, (await me(bella)).maxEnergy];
    const price = async (call: Call) => (await call("GET", "/api/shops/chx")).body.products.find((p: any) => p.gold > 100).gold;
    const fullPrice = await price(bella);
    vi.setSystemTime(NEXT_WEEK);
    expect((await news(altus)).cup.trophies.map((t: any) => t.holder)).toEqual(["Audepint", "Gemini", "Gemini"]);
    expect([(await me(altus)).maxEnergy, (await me(bella)).maxEnergy]).toEqual([before[0] + 1, before[1]]);
    expect(await price(bella)).toBe(Math.ceil(fullPrice * 0.85));
    expect(await price(altus)).toBe(fullPrice);
    const points = await db.query("SELECT username, points - 100 AS points FROM reputations JOIN users ON id = user_id WHERE points > 100 ORDER BY username");
    expect(points.rows).toEqual([{ username: "Altus", points: 30 }, { username: "Bella", points: 20 }]);
    expect((await me(carlo)).notices).toMatchObject([
      { title: "Coupe des écoles", rewards: ["10 points de réputation : Gemini"] },
      { text: expect.stringContaining("Top Ten de son école") },
    ]);
    await news(altus);
    expect((await db.query("SELECT week FROM cups ORDER BY week")).rows).toEqual([{ week: WEEK - 1 }, { week: WEEK }]);
    await expectBalancedLedger();
  });
});

describe("aurificateur", () => {
  it("donne un score à battre, et des kubors quand il est battu", async () => {
    const call = await pupil("Altus", "ap");
    await db.query("INSERT INTO belongings (user_id, item) VALUES (1, 'apa')");
    const first = await playOnce(call);
    expect(first.play.goldScore).toBeGreaterThan(0);
    await db.query("UPDATE plays SET score = 1");
    const { body: play } = await call("POST", "/api/plays");
    await db.query("UPDATE plays SET gold_score = 10 WHERE id = $1", [play.id]);
    const { body } = await call("POST", `/api/plays/${play.id}/actions`, { from: 0, actions: finishedGame(play).actions });
    expect(body.gains.golden.gold).toBeGreaterThan(0);
    expect(body.gains.golden.gold).toBe(Math.round((body.gains.gold - body.gains.golden.gold) / 2));
    await expectBalancedLedger();
  });

  it("n'agit ni sans l'objet, ni dans un mode spécial", async () => {
    const call = await pupil("Altus", "ap");
    expect((await playOnce(call)).play.goldScore).toBeNull();
    await db.query("INSERT INTO belongings (user_id, item) VALUES (1, 'apa')");
    await give({ tokens: 5 });
    await transaction(db, (tx) => changeReputation(tx, 1, { ap: 600 }, "test"));
    await put({ place_id: "apcol" });
    expect((await playOnce(call)).play).toMatchObject({ goldScore: null, isCup: false });
  });
});

describe("Troc Trotteur", () => {
  it("propose chaque jour quatre échanges raisonnables", () => {
    const price = new Map(elements.map((e) => [`Elt(${e.id})`, e.price]));
    for (let i = 0; i < 300; i++) {
      const day = new Date(NOW.getTime() + i * 86_400_000).toISOString().slice(0, 10);
      const deals = barterDeals(day);
      expect(deals).toHaveLength(4);
      for (const { item, quantity, wants: [wants] } of deals) {
        expect(wants.item).not.toBe(item);
        const ratio = (price.get(wants.item)! * wants.quantity) / (price.get(item)! * quantity);
        expect(ratio, `${day} ${item} contre ${wants.item}`).toBeGreaterThan(0.4);
        expect(ratio, `${day} ${item} contre ${wants.item}`).toBeLessThan(2);
      }
    }
    expect(new Set(Array.from({ length: 60 }, (_, i) => barterPlace(`2027-03-${i}`))).size).toBeGreaterThan(5);
  });

  it("échange des éléments une fois par jour, là où il se trouve", async () => {
    const call = await pupil("Altus", "ap");
    const place = barterPlace("2027-01-13");
    expect((await news(call)).barter.id).toBe(place);
    await put({ place_id: place });
    expect((await call("GET", "/api/kingdom")).body.shops).toContainEqual(expect.objectContaining({ id: "troc" }));
    const [deal] = barterDeals("2027-01-13");
    const buy = () => call("POST", "/api/shops/troc/buy", { product: deal.id, quantity: 1 });
    expect((await buy()).status).toBe(409);
    const [want] = deal.wants;
    await give({ [want.item]: want.quantity + 20 });
    const { body } = await buy();
    expect(body.shop.products[0]).toMatchObject({ left: 0, wants: [{ ...want, stock: expect.any(Number) }] });
    expect((await call("GET", "/api/inventory")).body.items).toMatchObject({ [deal.item]: deal.quantity });
    expect((await buy()).status).toBe(409);
    await put({ place_id: openPlaces.find((p) => p.id !== place)!.id });
    expect((await call("GET", "/api/shops/troc")).status).toBe(404);
    await expectBalancedLedger();
  });
});

describe("journal et réputation", () => {
  it("classe les meilleurs scores de la semaine par mode, sans les quêtes", async () => {
    const call = await pupil("Altus", "ap");
    await pupil("Bella", "gm");
    await scored("Altus", 500);
    await scored("Altus", 900);
    await scored("Bella", 700, { week: null });
    await scored("Bella", 9000, { quest: "first" });
    await scored("Bella", 8000, { at: new Date("2027-01-08T12:00:00Z"), week: null });
    await scored("Bella", 300, { mode: "ice", week: null });
    const { boards, day, zoom, recipe } = await news(call);
    expect(boards.map((b: any) => b.scores)).toEqual([[{ username: "Altus", school: "ap", score: 900 }, { username: "Bella", school: "gm", score: 700 }], [{ username: "Bella", school: "gm", score: 300 }], [], [], []]);
    expect(day).toBe("2027-01-13");
    expect([zoom.text, recipe.name, recipe.category].every(Boolean)).toBe(true);
  });

  it("annonce une montée en réputation une seule fois", async () => {
    const call = await pupil("Altus", "ap");
    const gain = (points: number) => transaction(db, (tx) => changeReputation(tx, 1, { ap: points }, "test"));
    await gain(400);
    expect((await me(call)).notices).toEqual([]);
    await gain(2000);
    expect((await me(call)).notices).toEqual([{ text: "Nouvelle réputation obtenue : **A bras ouverts** avec **Audepint** !\nDe nouveaux lieux et objets vous sont accessibles dans le royaume." }]);
    await gain(-1500);
    expect((await me(call)).notices).toEqual([]);
    await transaction(db, (tx) => change(tx, 1, { gold: 1 }, "test"));
    await expectBalancedLedger();
  });
});
