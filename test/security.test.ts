import { describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.ts";
import { config, db, origin } from "./server.ts";

describe("sécurité du serveur", () => {
  it("compte les tentatives de connexion par visiteur, même s'il invente une adresse", async () => {
    const app = await buildApp(db, { ...config, trustProxy: true });
    const login = async (forwarded: string) =>
      (await app.inject({ method: "POST", url: "/api/auth/login", headers: { origin, "x-forwarded-for": forwarded }, payload: { login: "x", password: "x" } })).statusCode;
    for (let i = 0; i < 10; i++) expect(await login(`10.0.0.${i}, 203.0.113.9`)).toBe(401);
    expect(await login("10.0.0.99, 203.0.113.9")).toBe(429);
    expect(await login("203.0.113.10")).toBe(401);
    await app.close();
  });

  it("n'autorise que les scripts du jeu, et impose HTTPS quand le site l'utilise", async () => {
    const headersOf = async (address: string) => {
      const app = await buildApp(db, { ...config, origin: address });
      const { headers } = await app.inject({ url: "/api/me" });
      await app.close();
      return headers;
    };
    const plain = await headersOf("http://localhost:3000");
    expect(plain["content-security-policy"]).toContain("default-src 'self'");
    expect(plain["content-security-policy"]).not.toMatch(/unsafe|\*|https?:/);
    expect(plain["strict-transport-security"]).toBeUndefined();
    expect((await headersOf("https://example.org"))["strict-transport-security"]).toContain("max-age=");
  });
});
