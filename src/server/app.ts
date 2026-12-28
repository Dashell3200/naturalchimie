import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import cookie from "@fastify/cookie";
import rateLimit from "@fastify/rate-limit";
import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyError } from "fastify";
import { registerAdmin } from "./admin.ts";
import { registerAlchemy } from "./alchemy.ts";
import { registerAuth } from "./auth.ts";
import { registerClassRace } from "./classRace.ts";
import { registerChristmas } from "./christmas.ts";
import { registerClasses } from "./classes.ts";
import type { ServerConfig } from "./config.ts";
import type { Db } from "./db.ts";
import { registerDialogs } from "./dialogs.ts";
import { HttpError } from "./errors.ts";
import { registerFaces } from "./face.ts";
import { registerForum } from "./forum.ts";
import { registerKingdom } from "./kingdom.ts";
import { registerMerchants } from "./merchants.ts";
import { registerMessages } from "./messages.ts";
import { registerModeration } from "./moderation.ts";
import { registerNews } from "./news.ts";
import { registerRankings } from "./rankings.ts";
import { registerPlays } from "./plays.ts";
import { registerProfiles } from "./profile.ts";
import { registerPress } from "./press.ts";
import { actingAsPlayer } from "./asPlayer.ts";
import { registerQuests } from "./quests.ts";
import { registerTitles } from "./titles.ts";
import type { App } from "./routes.ts";
import { registerSponsors } from "./sponsors.ts";
import { registerWheel } from "./wheel.ts";

/** What a page may load: only the game's own files. No inline script, so an injected one would not run. */
const CONTENT_POLICY = [
  "default-src 'self'",
  // PixiJS decodes images in workers it makes itself.
  "worker-src blob:",
  "img-src 'self' data: blob:",
  "connect-src 'self' data: blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const CLIENT = join(import.meta.dirname, "../../dist");

export async function buildApp(db: Db, config: ServerConfig, client = CLIENT) {
  // Only the proxy in front of the server is believed: visitors can write any address before the one it adds.
  const trustProxy = config.trustProxy && ((_address: string, hop: number) => hop === 0);
  const app = Fastify({ bodyLimit: 16 * 1024, trustProxy, logger: config.log }) as App;

  app.setErrorHandler((error: FastifyError | HttpError, request, reply) => {
    if (error instanceof HttpError) return reply.code(error.statusCode).send({ error: error.message });
    // PostgreSQL has no room for the character of code zero in a text.
    const status = error.code === "22021" || error.code === "22P05" ? 400 : error.statusCode ?? 500;
    if (status === 429) return reply.code(429).send({ error: "Trop de tentatives. Réessayez dans quelques minutes." });
    if (status < 500) return reply.code(status).send({ error: "Requête invalide." });
    request.log.error(error);
    return reply.code(500).send({ error: "Une erreur est survenue. Réessayez." });
  });

  // An action with nothing to answer returns nothing.
  app.addHook("onSend", async (_request, reply, payload) => {
    if (payload === undefined && reply.statusCode === 200) reply.code(204);
  });

  app.addHook("onRequest", async (request, reply) => {
    reply.headers({
      "x-content-type-options": "nosniff",
      "referrer-policy": "same-origin",
      "x-frame-options": "DENY",
      "content-security-policy": CONTENT_POLICY,
      ...(config.origin.startsWith("https:") && { "strict-transport-security": "max-age=31536000" }),
    });
    if (request.url.startsWith("/api/")) reply.header("cache-control", "no-store");
    // Another site must not be able to act on behalf of a logged-in player.
    const { origin } = request.headers;
    if (request.method !== "GET" && request.method !== "HEAD" && origin && origin !== config.origin) {
      throw new HttpError(403, "Origine refusée.");
    }
  });

  await app.register(cookie);
  // Registered before the rate limit, which only covers what follows: a page loads dozens of images.
  const hasClient = existsSync(client);
  if (hasClient) {
    await app.register(fastifyStatic, {
      root: client,
      setHeaders: (reply, path) => {
        // Vite names these files after their content.
        if (dirname(path) === join(client, "assets")) reply.header("cache-control", "public, max-age=31536000, immutable");
      },
    });
  }
  await app.register(rateLimit, { max: 300, timeWindow: "1 minute" });

  const { requireUser } = registerAuth(app, db, config);
  const asPlayer = actingAsPlayer(db, config, requireUser);
  registerProfiles(app, db, config, asPlayer);
  registerPlays(app, asPlayer);
  registerAlchemy(app, asPlayer);
  registerKingdom(app, asPlayer);
  registerMerchants(app, asPlayer);
  registerQuests(app, asPlayer);
  registerDialogs(app, asPlayer);
  registerFaces(app, asPlayer);
  registerClasses(app, asPlayer);
  registerClassRace(app, asPlayer);
  registerNews(app, asPlayer);
  registerRankings(app, asPlayer);
  registerMessages(app, asPlayer);
  registerForum(app, asPlayer);
  registerPress(app, asPlayer);
  registerModeration(app, asPlayer);
  registerTitles(app, asPlayer);
  registerChristmas(app, asPlayer);
  registerWheel(app, asPlayer);
  registerSponsors(app, asPlayer);
  if (config.adminMode) registerAdmin(app, asPlayer);

  app.setNotFoundHandler((request, reply) => {
    const isPage = request.method === "GET" && !request.url.startsWith("/api/") && !/\.\w+$/.test(request.url);
    if (hasClient && isPage) return reply.sendFile("index.html");
    return reply.code(404).send({ error: "Introuvable." });
  });
  return app;
}
