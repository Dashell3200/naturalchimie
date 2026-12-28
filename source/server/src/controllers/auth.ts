/** Sessions: who sends a request, and how they leave. How they come in is in signIn.ts. */
import { say } from "@naturalchimie/common/text.ts";
import { createHash, randomBytes } from "node:crypto";
import type { FastifyReply } from "fastify";
import { deleteAccount, memberOf } from "../models/player/accounts.ts";
import { lockPlayer, type WithSession } from "./asPlayer.ts";
import { DAY_MS } from "../core/calendar.ts";
import type { ServerConfig } from "../core/config.ts";
import { transaction, type Db, type Tx } from "../core/db.ts";
import { HttpError } from "../core/errors.ts";
import type { Eternaltwin } from "../core/eternaltwin.ts";
import { object, USERNAME, type App } from "../core/routes.ts";

const SESSION_DAYS = 30;
/** For the routes a program could try over and over. */
export const strictLimit = { rateLimit: { max: 10, timeWindow: "10 minutes" } };

const sha256 = (token: string) => createHash("sha256").update(token).digest();

/** Signs a player out everywhere. */
export const closeSessions = (tx: Tx, userId: number) => tx.query("DELETE FROM sessions WHERE user_id = $1", [userId]);

export type OpenSession = (request: WithSession, reply: FastifyReply, userId: number) => Promise<void>;
/** A cookie the page cannot read. Over https, its name ties it to this very host: no other game of the same domain can set it. */
export function cookieOf({ origin }: Pick<ServerConfig, "origin">, name: string) {
  const secure = origin.startsWith("https:");
  return { name: secure ? `__Host-${name}` : name, options: { path: "/", httpOnly: true, secure, sameSite: "lax" } as const };
}

export function registerAuth(app: App, db: Db, config: ServerConfig, eternaltwin: Eternaltwin | null) {
  const cookie = cookieOf(config, "session");

  const requireUser = async (request: WithSession): Promise<number> => {
    const token = request.cookies[cookie.name];
    if (token) {
      const { rows } = await db.query<{ user_id: number }>(
        "SELECT user_id FROM sessions WHERE token_hash = $1 AND expires_at > now()",
        [sha256(token)],
      );
      if (rows[0]) return rows[0].user_id;
    }
    throw new HttpError(401, say("errors.signIn"));
  };

  const closeSession = async (request: WithSession) => {
    const token = request.cookies[cookie.name];
    if (token) await db.query("DELETE FROM sessions WHERE token_hash = $1", [sha256(token)]);
  };

  const openSession: OpenSession = async (request, reply, userId) => {
    await closeSession(request);
    const token = randomBytes(32).toString("base64url");
    const expires = new Date(Date.now() + SESSION_DAYS * DAY_MS);
    await db.query("DELETE FROM sessions WHERE user_id = $1 AND expires_at <= now()", [userId]);
    await db.query("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)", [sha256(token), userId, expires]);
    reply.setCookie(cookie.name, token, { ...cookie.options, expires });
  };

  app.post("/api/auth/logout", async (request, reply) => {
    await closeSession(request);
    reply.clearCookie(cookie.name, cookie.options);
  });

  /** The player types their own name: nobody does that by mistake. */
  app.delete("/api/me", { config: strictLimit, schema: { body: object({ username: USERNAME }) } }, async (request, reply) => {
    const userId = await requireUser(request);
    const member = await transaction(db, async (tx) => {
      const player = await lockPlayer(tx, userId, config.dailyTokens);
      const { rows: [user] } = await tx.query<{ username: string }>("SELECT username FROM users WHERE id = $1", [userId]);
      const linked = await memberOf(tx, userId);
      if (user.username.toLowerCase() !== request.body.username.trim().toLowerCase()) throw new HttpError(403, say("errors.wrongName"));
      await deleteAccount(tx, player);
      return linked;
    });
    reply.clearCookie(cookie.name, cookie.options);
    // The account is gone whatever happens there, where the player can also hide the game.
    if (member) await eternaltwin?.forgetStatistics(member).catch(() => {});
  });

  return { requireUser, openSession };
}
