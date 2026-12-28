import { describe, expect, it } from "vitest";
import { avatarUrl, isStartFace, START_CHOICES } from "@naturalchimie/common/avatarParts.ts";
import { drawAvatar, type AvatarData } from "../source/server/src/views/avatarDrawing.ts";
import { avatarOf, randomFace } from "../source/server/src/models/player/face.ts";
import { readData } from "../source/server/src/models/world/items.ts";
import { app, client, db, newPlayer } from "./server.ts";

const data = readData<AvatarData>("avatar");
const metamorphoses = readData<AvatarData>("avatarMisc");
const plain = START_CHOICES.map(() => 0);
const withPart = (part: number, value: number) => plain.with(part, value);

describe("dessin des personnages", () => {
  it("dessine les six personnages dans chaque tenue, chaque silhouette et chaque école", () => {
    for (let character = 0; character < 6; character++) {
      for (let i = 0; i < 6; i++) {
        const svg = drawAvatar(data, plain.with(0, character).with(1, i).with(2, i % 5).with(3, i), "full");
        expect(svg).toMatch(/^<svg [^>]*viewBox="0 0 200 300">/);
        expect(svg).not.toMatch(/NaN|undefined/);
        // Every gradient and every mask mentioned exists.
        for (const [, id] of svg.matchAll(/url\(#(\w+)\)/g)) expect(svg).toContain(`id="${id}"`);
      }
    }
  });

  it("dessine les huit métamorphoses, avec leurs parties tirées au hasard", () => {
    const seen = new Set<string>();
    for (let character = 8; character < 16; character++) {
      for (let i = 0; i < 100; i += 9) {
        const svg = drawAvatar(metamorphoses, plain.map((_, part) => (part === 0 ? character : i)), "full");
        expect(svg).toMatch(/^<svg [^>]*viewBox="0 0 200 300">/);
        expect(svg).not.toMatch(/NaN|undefined/);
        for (const [, id] of svg.matchAll(/url\(#(\w+)\)/g)) expect(svg).toContain(`id="${id}"`);
      }
      seen.add(drawAvatar(metamorphoses, withPart(0, character), "portrait"));
    }
    expect(seen.size).toBe(8);
  });

  it("ne montre pas les masques", () => {
    for (let background = 0; background < 9; background++) expect(drawAvatar(data, withPart(5, background), "full")).not.toContain('fill="#00ff00"');
  });

  it("suit chaque partie et chaque couleur de départ", () => {
    // Silhouette 0 and school 0 are enough: only the parts to choose matter here.
    const unchanged = START_CHOICES.flatMap((n, part) => (n > 1 && drawAvatar(data, withPart(part, 1), "full") === drawAvatar(data, plain, "full") ? [part] : []));
    expect(unchanged).toEqual([]);
  });

  it("cadre le portrait sur le visage", () => {
    const [x, y, width, height] = /viewBox="([^"]+)"/.exec(drawAvatar(data, plain, "portrait"))![1].split(" ").map(Number);
    expect(width).toBeLessThan(150);
    expect(height).toBeLessThan(120);
    expect(x).toBeGreaterThan(0);
    expect(y).toBeGreaterThan(0);
  });

  it("habille selon l'école et le niveau", () => {
    const uniform = (school: "gu" | "gm" | "ap" | "sk" | "jz", grade: number) => avatarOf({ face: plain, school, grade }).split(".").slice(2, 4).map(Number);
    // The rest comes from GRADE_AVATAR, in Data.hx.
    expect(Array.from({ length: 16 }, (_, grade) => uniform("jz", grade)[1])).toEqual([0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 3, 3, 4, 4, 5]);
    expect((["gu", "gm", "ap", "sk", "jz"] as const).map((school) => uniform(school, 0)[0])).toEqual([0, 1, 2, 3, 4]);
  });

  it("ne tire au hasard que des apparences de départ", () => {
    for (let i = 0; i < 50; i++) expect(isStartFace(randomFace())).toBe(true);
  });
});

describe("API des personnages", () => {
  it("sert une image gardée par le navigateur", async () => {
    const url = avatarUrl(plain.join("."), "portrait");
    const response = await app.inject({ url });
    expect(response.statusCode).toBe(200);
    expect(response.headers).toMatchObject({ "content-type": "image/svg+xml", "cache-control": expect.stringContaining("immutable") });
    expect(response.body).toMatch(/^<svg/);
    const zipped = await app.inject({ url, headers: { "accept-encoding": "gzip" } });
    expect(zipped.headers["content-encoding"]).toBe("gzip");
    expect(zipped.rawPayload.length).toBeLessThan(response.rawPayload.length / 2);
  });

  it("montre un joueur métamorphosé", async () => {
    const image = async (character: number) => (await app.inject({ url: avatarUrl(withPart(0, character).join("."), "portrait") })).body;
    expect(await image(13)).toBe(drawAvatar(metamorphoses, withPart(0, 13), "portrait"));
    expect(await image(5)).toBe(drawAvatar(data, withPart(0, 5), "portrait"));
  });

  it("rend sa forme au joueur quand la métamorphose se termine", async () => {
    const call = await newPlayer();
    await db.query("UPDATE players SET face = $1", [plain]);
    const wear = (expires: string) => db.query(`INSERT INTO player_effects (user_id, effect, expires_at, face) VALUES (1, 'apav', now() + $2::interval, $1) ON CONFLICT (user_id, effect) DO UPDATE SET expires_at = excluded.expires_at`, [withPart(0, 12), expires]);
    const worn = async () => [(await call("GET", "/api/me")).body.avatar, (await call("GET", "/api/players/Altus")).body.avatar].map((face) => face.split(".")[0]);
    await wear("1 hour");
    expect(await worn()).toEqual(["12", "12"]);
    await wear("-1 hour");
    expect(await worn()).toEqual(["0", "0"]);
  });

  it("refuse une adresse mal formée", async () => {
    for (const url of ["/api/avatars/full/1.2.3", `/api/avatars/full/${plain.with(0, -1).join(".")}`, `/api/avatars/dos/${plain.join(".")}`]) {
      expect((await app.inject({ url })).statusCode, url).toBe(400);
    }
  });

  it("laisse choisir son personnage une seule fois", async () => {
    const call = await newPlayer();
    expect((await call("GET", "/api/me")).body.faceChosen).toBe(false);
    const face = plain.with(0, 5).with(17, 3);
    expect((await call("POST", "/api/me/face", { face })).status).toBe(204);
    const { body: me } = await call("GET", "/api/me");
    expect(me).toMatchObject({ faceChosen: true, avatar: face.join(".") });
    expect((await client()("GET", "/api/players/Altus")).body.avatar).toBe(face.join("."));
    expect((await call("POST", "/api/me/face", { face: plain })).status).toBe(409);
  });

  it("n'offre ni les parties réservées aux recettes, ni l'uniforme d'une école", async () => {
    const call = await newPlayer();
    for (const face of [withPart(7, 3), withPart(2, 1), withPart(3, 5), withPart(14, 2), withPart(0, -1), plain.slice(1)]) {
      expect((await call("POST", "/api/me/face", { face })).status).toBe(400);
    }
    expect((await client()("POST", "/api/me/face", { face: plain })).status).toBe(401);
    expect((await db.query("SELECT face_chosen FROM players")).rows).toEqual([{ face_chosen: false }]);
  });
});
