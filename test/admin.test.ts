import { describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.ts";
import { db, expectBalancedLedger, newPlayer, origin, player } from "./server.ts";

describe("mode admin", () => {
  it("recharge tout à chaque action une fois activé", async () => {
    const call = await player();
    expect((await call("GET", "/api/me")).body.admin).toBe(false);
    expect((await call("POST", "/api/admin/recipes")).status).toBe(403);
    expect((await call("POST", "/api/admin", { on: true })).status).toBe(204);
    const kingdom = (await call("GET", "/api/kingdom")).body;
    expect(kingdom.energy).toBe(99);
    expect((await call("POST", "/api/move", { to: kingdom.ways.find((m: any) => !m.blocked).id })).status).toBe(200);
    expect((await call("GET", "/api/me")).body).toMatchObject({ admin: true, energy: 99, tokens: 99, gold: 50_000 });
    const { rows } = await db.query("SELECT quantity FROM inventory_items WHERE item = 'Elt(27)'");
    expect(rows).toEqual([{ quantity: 99 }]);
    await expectBalancedLedger();

    await call("POST", "/api/admin", { on: false });
    expect((await call("GET", "/api/me")).body).toMatchObject({ admin: false, energy: 3 });
  });

  it("règle le niveau, le lieu, la réputation, les recettes et la quête", async () => {
    const call = await player();
    await call("POST", "/api/admin", { on: true });
    expect((await call("POST", "/api/admin/quest")).status).toBe(409);
    expect((await call("POST", "/api/admin/grade", { grade: 20 })).status).toBe(400);
    expect((await call("POST", "/api/admin/grade", { grade: 12 })).status).toBe(204);
    expect((await call("POST", "/api/admin/place", { place: "gmsch" })).status).toBe(204);
    expect((await call("POST", "/api/admin/reputation", { school: "jz", points: -100 })).status).toBe(204);
    expect((await call("POST", "/api/admin/recipes")).status).toBe(204);
    expect((await call("GET", "/api/me")).body.grade).toBe(12);
    const kingdom = (await call("GET", "/api/kingdom")).body;
    expect(kingdom.place.id).toBe("gmsch");
    expect(kingdom.reputations.find((r: any) => r.id === "jz").points).toBe(-100);
    await expectBalancedLedger();
  });

  it("remplit les étapes de la quête suivie, puis la laisse valider", async () => {
    const call = await newPlayer();
    await call("POST", "/api/admin", { on: true });
    expect((await call("POST", "/api/admin/quest")).status).toBe(204);
    expect((await call("GET", "/api/me")).status).toBe(200);
    const { rows } = await db.query("SELECT quest FROM quests_done UNION ALL SELECT quest FROM player_quests WHERE jsonb_array_length(progress->'done') > 0");
    expect(rows.map((r) => r.quest)).toContain("first");
    await expectBalancedLedger();
  });

  it("n'existe pas sur un serveur public", async () => {
    const app = await buildApp(db, { databaseUrl: "", host: "", port: 0, origin, dailyTokens: 2, trustProxy: false, adminMode: false, log: false });
    expect((await app.inject({ method: "POST", url: "/api/admin", headers: { origin }, payload: { on: true } })).statusCode).toBe(404);
    await app.close();
  });
});
