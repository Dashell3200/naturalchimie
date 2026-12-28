/** Sign-in by Eternaltwin: the OAuth 2.0 authorization code flow, then the news of the accounts it opened. */
import { say } from "@naturalchimie/common/text.ts";
import type { SignIn } from "@naturalchimie/common/contract.ts";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { FastifyReply, FastifyRequest } from "fastify";
import { createAccount, findByMember, firstFreeName, followName, gameName, linkMember } from "../models/player/accounts.ts";
import { closeSessions, cookieOf, strictLimit, type OpenSession } from "./auth.ts";
import type { ServerConfig } from "../core/config.ts";
import { transaction, type Db } from "../core/db.ts";
import { HttpError } from "../core/errors.ts";
import type { Eternaltwin } from "../core/eternaltwin.ts";
import type { PlayerTokens } from "../models/player/playerTokens.ts";
import { object, optional, text, USERNAME, type App } from "../core/routes.ts";
import { findSponsor } from "../models/player/sponsors.ts";

/** Time to sign in there and to accept the game. */
const ATTEMPT_SECONDS = 15 * 60;

/** In constant time, whatever the lengths. */
const same = (a: string, b: string) => timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());

export function registerSignIn(app: App, db: Db, config: ServerConfig, eternaltwin: Eternaltwin, tokens: PlayerTokens, openSession: OpenSession) {
  const attempt = cookieOf(config, "attempt");

  /** The page asks for the address, then goes there: another site cannot start this for the player. */
  app.post("/api/auth/start", { schema: { body: object({ sponsor: optional(USERNAME) }) } }, async (request, reply): Promise<SignIn> => {
    const { sponsor = "" } = request.body;
    if (sponsor) await transaction(db, (tx) => findSponsor(tx, sponsor));
    const state = randomBytes(32).toString("base64url");
    reply.setCookie(attempt.name, `${state}.${sponsor}`, { ...attempt.options, maxAge: ATTEMPT_SECONDS });
    return { url: eternaltwin.authorizeUrl(state) };
  });

  const query = object({ state: optional(text(200)), code: optional(text(4000)), error: optional(text(200)) });
  // The player is looking at this address: whatever goes wrong, they must land on a page of the game.
  const errorHandler = (error: unknown, request: FastifyRequest, reply: FastifyReply) => {
    request.log.warn(error);
    return reply.redirect(`${config.origin}/?connexion=echec`);
  };
  app.get("/api/auth/callback", { errorHandler, config: { rateLimit: { ...strictLimit.rateLimit, max: 30 } }, schema: { querystring: query } }, async (request, reply) => {
    const { state, code, error } = request.query;
    const [expected, sponsor] = (request.cookies[attempt.name] ?? "").split(".");
    const back = (outcome = "") => reply.redirect(`${config.origin}/${outcome && `?connexion=${outcome}`}`);
    // The answer must be to a question this very browser asked.
    if (!expected || !state || !same(state, expected)) return back("echec");
    reply.clearCookie(attempt.name, attempt.options);
    if (error) return back("refus");
    if (!code) return back("echec");
    const { id, name, grant } = await eternaltwin.identify(code);
    const userId = await transaction(db, async (tx) => {
      // Two tabs may come back at once.
      await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [id]);
      const known = await findByMember(tx, id);
      if (known !== null) {
        await followName(tx, known, name);
        await tokens.keep(tx, known, grant);
        return known;
      }
      const godparent = sponsor ? await findSponsor(tx, sponsor).catch(() => null) : null;
      const created = await firstFreeName(gameName(name), (candidate) => createAccount(tx, candidate, godparent, config.dailyTokens));
      await linkMember(tx, created, id);
      await tokens.keep(tx, created, grant);
      return created;
    });
    await openSession(request, reply, userId);
    return back();
  });

  /** Eternaltwin sends each event again until it is received, sometimes twice or late. At worst a player signs in again. */
  app.post("/api/auth/events", { schema: { body: object({ event: text(100), id: text(100), time: text(100), user: object({ type: text(100), id: text(100) }) }) } }, async (request) => {
    const [, credentials = ""] = /^Basic (\S+)$/.exec(request.headers.authorization ?? "") ?? [];
    const [, password = ""] = /^eternaltwin\.[^:]*:(.*)$/s.exec(Buffer.from(credentials, "base64").toString()) ?? [];
    if (!same(password, eternaltwin.clientSecret)) throw new HttpError(401, say("errors.signIn"));
    const { event, user: { id } } = request.body;
    if (event === "UserDeleted" || event === "UserDisabled" || event === "UserAccessRevoked") {
      // They cannot sign in again until Eternaltwin lets them.
      await transaction(db, async (tx) => {
        const userId = await findByMember(tx, id);
        if (userId === null) return;
        await closeSessions(tx, userId);
        await tokens.keep(tx, userId, null);
      });
    } else if (event === "UserUpdated" && (await transaction(db, (tx) => findByMember(tx, id))) !== null) {
      const { name } = await eternaltwin.readMember(id);
      await transaction(db, async (tx) => {
        const userId = await findByMember(tx, id);
        if (userId !== null) await followName(tx, userId, name);
      });
    }
  });
}
