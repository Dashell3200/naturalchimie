import { describe, expect, it } from "vitest";
import { buildApp } from "../server/src/app.ts";
import { transaction } from "../server/src/db.ts";
import { client, config, db, newPlayer, origin, password, player } from "./server.ts";

describe("sécurité du serveur", () => {
  it("compte les tentatives de connexion par visiteur, même s'il invente une adresse", async () => {
    const app = await buildApp(db, { ...config, trustProxy: true });
    const login = async (forwarded: string) =>
      (await app.inject({ method: "POST", url: "/api/auth/login", headers: { origin, "x-forwarded-for": forwarded }, payload: { username: "x", password: "x" } })).statusCode;
    for (let i = 0; i < 10; i++) expect(await login(`10.0.0.${i}, 203.0.113.9`)).toBe(401);
    expect(await login("10.0.0.99, 203.0.113.9")).toBe(429);
    expect(await login("203.0.113.10")).toBe(401);
    await app.close();
  });

  it("limite le nombre de requêtes, quelle que soit l'écriture de l'adresse", async () => {
    const app = await buildApp(db, config);
    for (let i = 0; i < 300; i++) await app.inject({ url: "/api/me" });
    expect((await app.inject({ url: "/api/me" })).statusCode).toBe(429);
    expect((await app.inject({ url: "/%61pi/me" })).statusCode).toBe(429);
    await app.close();
  });

  it("ne laisse rien se charger depuis une réponse, et impose HTTPS quand le site l'utilise", async () => {
    const headersOf = async (address: string) => {
      const app = await buildApp(db, { ...config, origin: address });
      const { headers } = await app.inject({ url: "/api/me" });
      await app.close();
      return headers;
    };
    const plain = await headersOf("http://localhost:3000");
    expect(plain["content-security-policy"]).toContain("default-src 'none'");
    expect(plain["strict-transport-security"]).toBeUndefined();
    expect((await headersOf("https://example.org"))["strict-transport-security"]).toContain("max-age=");
  });
});

describe("abus des joueurs", () => {
  it("ne garde rien du mode admin sur un serveur public", async () => {
    const call = await player();
    expect((await call("POST", "/api/admin", { on: true })).status).toBe(204);
    const { cookie } = await client()("POST", "/api/auth/login", { username: "Altus", password });
    await db.query("UPDATE players SET energy = 1");
    const app = await buildApp(db, { ...config, adminMode: false });
    const { energy } = (await app.inject({ url: "/api/me", cookies: { [cookie!.name]: cookie!.value } })).json();
    expect(energy).toBe(1);
    await app.close();
  });

  it("laisse des connexions aux autres quand un joueur envoie tout à la fois", async () => {
    const call = await player();
    const holder = await db.connect();
    await holder.query("BEGIN");
    await holder.query("SELECT 1 FROM players FOR UPDATE");
    const flood = Array.from({ length: 30 }, () => call("GET", "/api/me"));
    await new Promise((resolve) => setTimeout(resolve, 300));
    // The one that waits in the database, and the test's own.
    expect(db.totalCount - db.idleCount).toBe(2);
    await holder.query("ROLLBACK");
    holder.release();
    expect((await Promise.all(flood)).every(({ status }) => status === 200)).toBe(true);
  });

  it("limite l'export des données, le plus lourd de tous les envois", async () => {
    const call = await player();
    for (let i = 0; i < 10; i++) expect((await call("GET", "/api/me/export")).status).toBe(200);
    expect((await call("GET", "/api/me/export")).status).toBe(429);
  });

  it("recommence une action que PostgreSQL annule pour interblocage", async () => {
    await newPlayer("Altus");
    await newPlayer("Brena");
    const lock = (first: number, second: number) => transaction(db, async (tx) => {
      await tx.query("SELECT 1 FROM players WHERE user_id = $1 FOR UPDATE", [first]);
      await new Promise((resolve) => setTimeout(resolve, 200));
      return (await tx.query("SELECT 1 FROM players WHERE user_id = $1 FOR UPDATE", [second])).rowCount;
    });
    expect(await Promise.all([lock(1, 2), lock(2, 1)])).toEqual([1, 1]);
  });

  it("refuse les textes et les noms que le serveur ne sait pas lire", async () => {
    const call = await player();
    expect((await client()("POST", "/api/auth/login", { username: "a\u0000", password: "x" })).status).toBe(400);
    expect((await call("GET", "/api/players/a%00")).status).toBe(400);
    expect((await call("POST", "/api/teleport", { teleporter: "constructor" })).status).toBe(422);
  });

  it("efface les messages que plus personne ne peut lire", async () => {
    const [altus, brena] = [await player("Altus"), await player("Brena")];
    for (const subject of ["Un", "Deux"]) await db.query("INSERT INTO messages (sender_id, recipient_id, subject, body) VALUES (1, 2, $1, $1)", [subject]);
    await brena("DELETE", "/api/letters/1");
    await altus("DELETE", "/api/me", { username: "Altus" });
    expect((await db.query("SELECT subject FROM messages")).rows).toEqual([{ subject: "Deux" }]);
    await brena("DELETE", "/api/me", { username: "Brena" });
    expect((await db.query("SELECT 1 FROM messages")).rowCount).toBe(0);
  });

  it("efface aussi un message signalé, une fois le signalement fermé ou son auteur parti", async () => {
    const [, brena, modo] = [await player("Altus"), await player("Brena"), await player("Modo")];
    await db.query("UPDATE users SET moderator = true WHERE username = 'Modo'");
    for (const subject of ["Un", "Deux"]) await db.query("INSERT INTO messages (sender_id, recipient_id, subject, body) VALUES (1, 2, $1, $1)", [subject]);
    await db.query("INSERT INTO reports (reporter_id, message_id, reason) VALUES (2, 1, 'Insulte'), (2, 2, 'Insulte')");
    await db.query("UPDATE messages SET sender_deleted = true");
    await brena("DELETE", "/api/letters/1");
    expect((await db.query("SELECT 1 FROM messages")).rowCount).toBe(2);
    await modo("POST", "/api/moderation/reports/1/close");
    expect((await db.query("SELECT subject FROM messages")).rows).toEqual([{ subject: "Deux" }]);
    await brena("DELETE", "/api/me", { username: "Brena" });
    expect((await db.query("SELECT 1 FROM messages")).rowCount).toBe(0);
  });

  it("limite les signalements en attente d'un même joueur", async () => {
    const [, brena] = [await player("Altus"), await player("Brena")];
    await db.query("INSERT INTO topics (forum, title) VALUES ('general', 'x')");
    await db.query("INSERT INTO posts (topic_id, user_id, body) SELECT 1, 1, 'x' FROM generate_series(1, 21)");
    for (let id = 1; id <= 20; id++) expect((await brena("POST", `/api/posts/${id}/report`, { reason: "Insulte" })).status).toBe(204);
    expect((await brena("POST", "/api/posts/21/report", { reason: "Insulte" })).status).toBe(409);
  });
});
