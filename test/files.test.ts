import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.ts";
import { config, db } from "./server.ts";

const client = mkdtempSync(join(tmpdir(), "client-"));
mkdirSync(join(client, "assets"));
writeFileSync(join(client, "index.html"), "<main></main>");
writeFileSync(join(client, "assets", "index-abc.js"), "1");
writeFileSync(join(client, "logo.svg"), "<svg/>");
afterAll(() => rmSync(client, { recursive: true }));

describe("fichiers du client", () => {
  it("ne comptent pas dans la limite de requêtes, contrairement à l'API", async () => {
    const app = await buildApp(db, config, client);
    const get = (url: string) => app.inject({ url });
    for (let i = 0; i < 320; i++) await get("/logo.svg");
    expect((await get("/logo.svg")).statusCode).toBe(200);
    expect((await get("/royaume")).body).toBe("<main></main>");
    const api = await get("/api/me");
    expect(api.statusCode).toBe(401);
    expect(api.headers["x-ratelimit-remaining"]).toBe("299");
    for (let i = 0; i < 299; i++) await get("/api/me");
    expect((await get("/api/me")).statusCode).toBe(429);
    // Another spelling of the same address counts too.
    expect((await get("/%61pi/me")).statusCode).toBe(429);
    await app.close();
  });

  it("ne restent en cache que si leur nom dépend de leur contenu", async () => {
    const app = await buildApp(db, config, client);
    const cache = async (url: string) => (await app.inject({ url })).headers["cache-control"];
    expect(await cache("/assets/index-abc.js")).toContain("immutable");
    expect(await cache("/logo.svg")).toBe("public, max-age=0");
    expect(await cache("/royaume")).toBe("public, max-age=0");
    await app.close();
  });
});
