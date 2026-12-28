import { say } from "@naturalchimie/common/text.ts";
import cookie from "@fastify/cookie";
import rateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyError } from "fastify";
import { registerAdmin } from "./controllers/admin.ts";
import { registerAlchemy } from "./controllers/alchemy.ts";
import { registerAuth } from "./controllers/auth.ts";
import { registerClassRace } from "./controllers/classRace.ts";
import { registerChristmas } from "./controllers/christmas.ts";
import { registerClasses } from "./controllers/classes.ts";
import { registerCommunity } from "./controllers/community.ts";
import type { ServerConfig } from "./core/config.ts";
import type { Db } from "./core/db.ts";
import { registerDialogs } from "./controllers/dialogs.ts";
import { HttpError } from "./core/errors.ts";
import { connectEternaltwin } from "./core/eternaltwin.ts";
import { registerFaces } from "./controllers/face.ts";
import { registerForum } from "./controllers/forum.ts";
import { registerKingdom } from "./controllers/kingdom.ts";
import { registerMerchants } from "./controllers/merchants.ts";
import { registerInbox } from "./controllers/inbox.ts";
import { registerLetters } from "./controllers/letters.ts";
import { registerModeration } from "./controllers/moderation.ts";
import { registerNews } from "./controllers/news.ts";
import { registerRankings } from "./controllers/rankings.ts";
import { actingAsMember } from "./controllers/asMember.ts";
import { registerContacts } from "./controllers/contacts.ts";
import { registerNotifications } from "./controllers/notifications.ts";
import { registerThreads } from "./controllers/threads.ts";
import { playerTokens } from "./models/player/playerTokens.ts";
import { registerPlays } from "./controllers/plays.ts";
import { registerProfiles } from "./controllers/profile.ts";
import { registerPress } from "./controllers/press.ts";
import { actingAsPlayer } from "./controllers/asPlayer.ts";
import { registerQuests } from "./controllers/quests.ts";
import { registerTitles } from "./controllers/titles.ts";
import type { App } from "./core/routes.ts";
import { registerSignIn } from "./controllers/signIn.ts";
import { registerSponsors } from "./controllers/sponsors.ts";
import { registerWheel } from "./controllers/wheel.ts";

/** The API answers data, never a page: nothing in an answer may load or run. The pages' own policy is in source/client/nginx. */
const CONTENT_POLICY = "default-src 'none'; frame-ancestors 'none'";

export async function buildApp(db: Db, config: ServerConfig) {
  // Only the proxy in front of the server is believed: visitors can write any address before the one it adds.
  const trustProxy = config.trustProxy && ((_address: string, hop: number) => hop === 0);
  const app = Fastify({ bodyLimit: 16 * 1024, trustProxy, logger: config.log }) as App;

  app.setErrorHandler((error: FastifyError | HttpError, request, reply) => {
    if (error instanceof HttpError) return reply.code(error.statusCode).send({ error: error.text });
    // PostgreSQL has no room for the character of code zero in a text.
    const status = error.code === "22021" || error.code === "22P05" ? 400 : error.statusCode ?? 500;
    if (status === 429) return reply.code(429).send({ error: say("errors.tooManyRequests") });
    if (status < 500) return reply.code(status).send({ error: say("errors.badRequest") });
    request.log.error(error);
    return reply.code(500).send({ error: say("errors.failure") });
  });

  // An action with nothing to answer returns nothing.
  app.addHook("onSend", async (_request, reply, payload) => {
    if (payload === undefined && reply.statusCode === 200) reply.code(204);
  });

  app.addHook("onRequest", async (request, reply) => {
    reply.headers({
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "same-origin",
      "x-frame-options": "DENY",
      "content-security-policy": CONTENT_POLICY,
      ...(config.origin.startsWith("https:") && { "strict-transport-security": "max-age=31536000" }),
    });
    // Another site must not be able to act on behalf of a logged-in player.
    const { origin } = request.headers;
    if (request.method !== "GET" && request.method !== "HEAD" && origin && origin !== config.origin) {
      throw new HttpError(403, say("errors.badOrigin"));
    }
  });

  await app.register(cookie);
  await app.register(rateLimit, { max: 300, timeWindow: "1 minute" });

  const eternaltwin = config.eternaltwin && connectEternaltwin(config.eternaltwin, config.origin);
  const { requireUser, openSession } = registerAuth(app, db, config, eternaltwin);
  const tokens = config.eternaltwin && playerTokens(config.eternaltwin.clientSecret);
  if (eternaltwin && tokens) registerSignIn(app, db, config, eternaltwin, tokens, openSession);
  // Loaded only when asked for: the production image does not have this file.
  if (config.passwords) (await import("./dev/passwords.ts")).registerPasswords(app, db, config.dailyTokens, openSession);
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
  registerLetters(app, asPlayer);
  registerContacts(app, asPlayer);
  const asMember = tokens && actingAsMember(asPlayer, tokens);
  registerInbox(app, db, asPlayer, eternaltwin && asMember ? { asMember, eternaltwin } : null);
  registerForum(app, asPlayer);
  if (eternaltwin && asMember) {
    registerCommunity(app, asMember, eternaltwin);
    registerThreads(app, db, asPlayer, asMember, eternaltwin);
    registerNotifications(app, db, asMember, eternaltwin);
  }
  registerPress(app, asPlayer);
  registerModeration(app, asPlayer);
  registerTitles(app, asPlayer);
  registerChristmas(app, asPlayer);
  registerWheel(app, asPlayer);
  registerSponsors(app, asPlayer);
  if (config.adminMode) registerAdmin(app, asPlayer);

  app.setNotFoundHandler((_request, reply) => reply.code(404).send({ error: say("errors.notFound") }));
  return app;
}
