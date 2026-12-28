import { describe, expect, it } from "vitest";
import { restAngle, sliceAt, startSpin, TICKS_PER_SECOND } from "../source/client/src/utils/wheelMotion.ts";
import { transaction } from "../source/server/src/core/db.ts";
import { reread, type Player } from "../source/server/src/models/player/player.ts";
import type { Prize } from "@naturalchimie/common/contract.ts";
import { WHEEL_PLACE } from "@naturalchimie/common/landmarks.ts";
import { spin } from "../source/server/src/models/world/wheel.ts";
import { client, db, expectBalancedLedger, finishedGame, give, password, player, put } from "./server.ts";

const spinFor = (prize: Prize) => transaction(db, async (tx) => spin(tx, await reread(tx, { user_id: 1 } as Player), prize));
const items = async () => Object.fromEntries((await db.query("SELECT item, quantity FROM inventory_items WHERE user_id = 1 AND quantity > 0")).rows.map((r) => [r.item, r.quantity]));

describe("la Chouette Roue de la Chance", () => {
  it("ne tourne qu'au siège de Chouettex, contre une chouette d'or", async () => {
    const call = await player();
    await give({ GodFather: 1 });
    expect((await call("GET", "/api/wheel")).status).toBe(409);
    expect((await call("POST", "/api/wheel/spin")).status).toBe(409);

    await put({ place_id: WHEEL_PLACE });
    expect((await call("GET", "/api/wheel")).body).toEqual({ owls: 1 });
    const { status, body } = await call("POST", "/api/wheel/spin");
    expect(status).toBe(200);
    expect(body).toMatchObject({ owls: 0, hat: true, text: expect.any(String) });
    expect((await call("POST", "/api/wheel/spin")).status).toBe(409);
    await expectBalancedLedger();
  });

  it("donne chaque lot", async () => {
    await player();
    await put({ place_id: WHEEL_PLACE });
    await give({ GodFather: 7 });
    const { rows: [before] } = await db.query("SELECT tokens FROM players WHERE user_id = 1");
    for (const prize of ["pyram1", "pyram3", "pyram5", "pa", "elt_fire"] as const) await spinFor(prize);
    const { rows: [after] } = await db.query("SELECT tokens FROM players WHERE user_id = 1");
    expect(after.tokens - before.tokens).toBe(9);
    const owned = await items();
    expect(owned.Pa).toBe(5);
    expect((owned["Elt(18)"] ?? 0) + (owned["Elt(19)"] ?? 0)).toBe(1);

    await spinFor("recipe");
    expect((await db.query("SELECT 1 FROM player_recipes WHERE user_id = 1 AND known")).rowCount).toBe(2);
    await expectBalancedLedger();
  });

  it("complète la poche promotionnelle en quatre quarts, puis donne un pyram", async () => {
    await player();
    await put({ place_id: WHEEL_PLACE });
    await give({ GodFather: 5 });
    const pocket = async () => (await db.query("SELECT belt_size, (SELECT string_agg(item, ',') FROM belongings WHERE user_id = 1 AND item LIKE 'gfs_') AS part FROM players WHERE user_id = 1")).rows[0];
    const { belt_size } = await pocket();
    for (const part of ["gfsa", "gfsb", "gfsc"]) {
      await spinFor("slot");
      expect(await pocket()).toEqual({ belt_size, part });
    }
    await spinFor("slot");
    expect(await pocket()).toEqual({ belt_size: belt_size + 1, part: "gfsd" });
    expect((await spinFor("slot")).items).toEqual({ tokens: 1 });
  });

  it("n'offre la casquette qu'à ceux qui ne la portent pas", async () => {
    await player();
    await put({ place_id: WHEEL_PLACE });
    await give({ GodFather: 2 });
    expect((await spinFor("pyram1")).hat).toBe(true);
    expect((await spinFor("pyram1")).hat).toBe(false);
    expect((await db.query("SELECT value FROM counters WHERE user_id = 1 AND counter = 'gfcas'")).rows).toEqual([{ value: 1 }]);
  });

  it("laisse parler Katarina devant sa roue seulement", async () => {
    const call = await player();
    expect((await call("POST", "/api/talk", { dialog: "wheel" })).status).toBe(409);
    await put({ place_id: WHEEL_PLACE });
    expect((await call("POST", "/api/talk", { dialog: "wheel" })).body.view).toMatchObject({ person: "Katarina", face: "kat" });
  });

  it("s'arrête sur la case gagnée", () => {
    const prizes: Prize[] = ["pyram1", "pyram3", "pyram5", "slot", "pa", "recipe", "elt_earth", "elt_water", "elt_fire", "elt_wind"];
    let from = { angle: restAngle("pyram3"), gears: [0, 0, 0, 0], blur: 0, wing: 0 };
    for (const prize of prizes) {
      const move = startSpin(from, restAngle(prize));
      let seconds = 0;
      for (let next = move(TICKS_PER_SECOND); next; next = move(TICKS_PER_SECOND)) {
        from = next;
        seconds++;
      }
      expect(sliceAt(from.angle)).toBe(prize);
      expect(seconds).toBeLessThan(40);
    }
  });
});

describe("le parrainage", () => {
  it("offre une chouette d'or au parrain quand son filleul finit sa première partie", async () => {
    const sponsor = await player("Altus");
    const friend = client();
    const account = { username: "Filleul", password };
    expect((await friend("POST", "/api/auth/register", { ...account, sponsor: "Personne" })).status).toBe(404);
    expect((await friend("POST", "/api/auth/register", { ...account, sponsor: "altus" })).status).toBe(201);
    await db.query("DELETE FROM player_quests WHERE user_id = 2");
    await db.query("INSERT INTO quests_done (user_id, quest, last_day) SELECT 2, unnest(ARRAY['first', 'bours', 'grim', 'siflex']), current_date");
    await db.query("UPDATE players SET place_id = 'agoraa' WHERE user_id = 2");
    expect((await sponsor("GET", "/api/sponsored")).body.friends).toMatchObject([{ username: "Filleul", games: 0 }]);

    for (const games of [1, 2]) {
      const { body: play } = await friend("POST", "/api/plays");
      const { actions } = finishedGame(play);
      expect((await friend("POST", `/api/plays/${play.id}/actions`, { from: 0, actions })).body.status).toBe("finished");
      await sponsor("GET", "/api/me");
      expect((await items()).GodFather).toBe(1);
      expect((await sponsor("GET", "/api/sponsored")).body.friends[0].games).toBe(games);
    }

    // The postman owl announces it only once.
    const waiting = async () => (await sponsor("GET", "/api/kingdom")).body.people.some((p: { id: string }) => p.id === "gfCall");
    expect(await waiting()).toBe(true);
    let { body } = await sponsor("POST", "/api/talk", { dialog: "gfCall" });
    while (body.view?.choices.length) ({ body } = await sponsor("POST", "/api/talk/answer", { choice: body.view.choices[0].id }));
    expect(await waiting()).toBe(false);
  });
});
