import { existsSync } from "node:fs";
import { join } from "node:path";
import cookie from "@fastify/cookie";
import rateLimit from "@fastify/rate-limit";
import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyError, type FastifyServerOptions } from "fastify";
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

export async function buildApp(db: Db, config: ServerConfig, options: FastifyServerOptions = {}) {
  const app = Fastify({ bodyLimit: 16 * 1024, trustProxy: config.trustProxy, ...options }) as App;

  app.setErrorHandler((error: FastifyError | HttpError, request, reply) => {
    if (error instanceof HttpError) return reply.code(error.statusCode).send({ error: error.message });
    const status = error.statusCode ?? 500;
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
    });
    if (request.url.startsWith("/api/")) reply.header("cache-control", "no-store");
    // Un autre site ne doit pas pouvoir agir au nom d'un joueur connecté.
    const { origin } = request.headers;
    if (request.method !== "GET" && request.method !== "HEAD" && origin && origin !== config.origin) {
      throw new HttpError(403, "Origine refusée.");
    }
  });

  await app.register(cookie);
  await app.register(rateLimit, { max: 300, timeWindow: "1 minute" });

  const { requireUser } = registerAuth(app, db, config);
  const asPlayer = actingAsPlayer(db, config.dailyTokens, requireUser);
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

  const dist = join(import.meta.dirname, "../../dist");
  const hasClient = existsSync(dist);
  if (hasClient) await app.register(fastifyStatic, { root: dist });
  app.setNotFoundHandler((request, reply) => {
    const isPage = request.method === "GET" && !request.url.startsWith("/api/") && !/\.\w+$/.test(request.url);
    if (hasClient && isPage) return reply.sendFile("index.html");
    return reply.code(404).send({ error: "Introuvable." });
  });
  return app;
}
