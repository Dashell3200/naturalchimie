import { createHash, randomBytes } from "node:crypto";
import { hash, verify } from "@node-rs/argon2";
import type { FastifyReply } from "fastify";
import { MAX_EMAIL, MAX_PASSWORD, MIN_PASSWORD, USERNAME_PATTERN } from "@naturalchimie/common/limits.ts";
import { DAY_MS, parisDay } from "./calendar.ts";
import { forgetMember } from "./classes.ts";
import type { ServerConfig } from "./config.ts";
import { transaction, type Db } from "./db.ts";
import { HttpError } from "./errors.ts";
import { randomFace } from "./face.ts";
import { leaveMailbox } from "./mailbox.ts";
import { welcome } from "./progress.ts";
import { lockPlayer, type WithSession } from "./asPlayer.ts";
import { startPrologue } from "./quests.ts";
import { email, object, optional, pattern, secret, text, USERNAME, type App } from "./routes.ts";
import { findSponsor } from "./sponsors.ts";

const SESSION_DAYS = 30;
// @node-rs/argon2 uses Argon2id by default.
const ARGON = { memoryCost: 19456, timeCost: 2, parallelism: 1 };
/** Compared when the account does not exist, so that the duration does not reveal it. */
const dummyHash = hash(randomBytes(16).toString("hex"), ARGON);

const sha256 = (token: string) => createHash("sha256").update(token).digest();

export function registerAuth(app: App, db: Db, config: ServerConfig) {
  const secure = config.origin.startsWith("https:");
  const cookieName = secure ? "__Host-session" : "session";
  const cookieOptions = { path: "/", httpOnly: true, secure, sameSite: "lax" } as const;
  const strictLimit = { rateLimit: { max: 10, timeWindow: "10 minutes" } };

  const requireUser = async (request: WithSession): Promise<number> => {
    const token = request.cookies[cookieName];
    if (token) {
      const { rows } = await db.query<{ user_id: number }>(
        "SELECT user_id FROM sessions WHERE token_hash = $1 AND expires_at > now()",
        [sha256(token)],
      );
      if (rows[0]) return rows[0].user_id;
    }
    throw new HttpError(401, "Connectez-vous pour continuer.");
  };

  const openSession = async (reply: FastifyReply, userId: number) => {
    const token = randomBytes(32).toString("base64url");
    const expires = new Date(Date.now() + SESSION_DAYS * DAY_MS);
    await db.query("DELETE FROM sessions WHERE user_id = $1 AND expires_at <= now()", [userId]);
    await db.query("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)", [sha256(token), userId, expires]);
    reply.setCookie(cookieName, token, { ...cookieOptions, expires });
  };

  const checkPassword = async (userId: number | undefined, password: string) => {
    const { rows } = await db.query<{ password_hash: string }>(
      "SELECT password_hash FROM identities WHERE user_id = $1 AND provider = 'password'",
      [userId ?? null],
    );
    const valid = await verify(rows[0]?.password_hash ?? (await dummyHash), password);
    return valid && rows.length > 0;
  };


  app.post(
    "/api/auth/register",
    {
      config: strictLimit,
      schema: { body: object({ username: pattern(USERNAME_PATTERN), email, password: secret(MIN_PASSWORD, MAX_PASSWORD), sponsor: optional(USERNAME) }) },
    },
    async (request, reply) => {
      const { username, email } = request.body;
      const passwordHash = await hash(request.body.password, ARGON);
      const userId = await transaction(db, async (tx) => {
        const sponsor = request.body.sponsor ? await findSponsor(tx, request.body.sponsor) : null;
        const { rows } = await tx.query<{ id: number }>(
          "INSERT INTO users (username, email) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING id",
          [username, email],
        );
        if (!rows[0]) throw new HttpError(409, "Ce pseudo ou cette adresse e-mail est déjà utilisé.");
        const { id } = rows[0];
        await tx.query("INSERT INTO identities (user_id, provider, subject, password_hash) VALUES ($1, 'password', $2, $3)", [id, String(id), passwordHash]);
        await tx.query(
          "INSERT INTO players (user_id, tokens, tokens_refilled_on, face, sponsor_id) VALUES ($1, 0, $2, $3, $4)",
          [id, parisDay(), randomFace(), sponsor],
        );
        await welcome(tx, id, config.dailyTokens);
        await startPrologue(tx, id);
        return id;
      });
      await openSession(reply, userId);
      return reply.code(201).send({ username });
    },
  );

  app.post(
    "/api/auth/login",
    { config: strictLimit, schema: { body: object({ login: text(MAX_EMAIL), password: text(MAX_PASSWORD) }) } },
    async (request, reply) => {
      const { rows } = await db.query<{ id: number; username: string }>(
        "SELECT id, username FROM users WHERE lower(username) = lower($1) OR lower(email) = lower($1)",
        [request.body.login],
      );
      const user = rows[0];
      if (!(await checkPassword(user?.id, request.body.password))) {
        throw new HttpError(401, "Identifiant ou mot de passe incorrect.");
      }
      await openSession(reply, user.id);
      return { username: user.username };
    },
  );

  app.post("/api/auth/logout", async (request, reply) => {
    const token = request.cookies[cookieName];
    if (token) await db.query("DELETE FROM sessions WHERE token_hash = $1", [sha256(token)]);
    reply.clearCookie(cookieName, cookieOptions);
  });

  app.delete(
    "/api/me",
    { config: strictLimit, schema: { body: object({ password: text(MAX_PASSWORD) }) } },
    async (request, reply) => {
      const userId = await requireUser(request);
      if (!(await checkPassword(userId, request.body.password))) throw new HttpError(403, "Mot de passe incorrect.");
      await transaction(db, async (tx) => {
        await forgetMember(tx, await lockPlayer(tx, userId, config.dailyTokens));
        await leaveMailbox(tx, userId);
        await tx.query("DELETE FROM users WHERE id = $1", [userId]);
      });
      reply.clearCookie(cookieName, cookieOptions);
    },
  );

  return { requireUser };
}
