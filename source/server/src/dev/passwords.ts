/** Accounts with a password, for development and tests only: this folder is not in the production image. See config.ts. */
import { hash, verify } from "@node-rs/argon2";
import { MAX_PASSWORD, MIN_PASSWORD, USERNAME_PATTERN } from "@naturalchimie/common/limits.ts";
import { randomBytes } from "node:crypto";
import { createAccount } from "../models/player/accounts.ts";
import { strictLimit, type OpenSession } from "../controllers/auth.ts";
import { transaction, type Db } from "../core/db.ts";
import { object, optional, pattern, secret, text, USERNAME, type App } from "../core/routes.ts";
import { findSponsor } from "../models/player/sponsors.ts";

// @node-rs/argon2 uses Argon2id by default.
const ARGON = { memoryCost: 19456, timeCost: 2, parallelism: 1 };
/** Compared when the account does not exist, so that the duration does not reveal it. */
const dummyHash = hash(randomBytes(16).toString("hex"), ARGON);

export function registerPasswords(app: App, db: Db, dailyTokens: number, openSession: OpenSession) {
  app.post(
    "/api/auth/register",
    { config: strictLimit, schema: { body: object({ username: pattern(USERNAME_PATTERN), password: secret(MIN_PASSWORD, MAX_PASSWORD), sponsor: optional(USERNAME) }) } },
    async (request, reply) => {
      const { username, sponsor } = request.body;
      const passwordHash = await hash(request.body.password, ARGON);
      const userId = await transaction(db, async (tx) => {
        const id = await createAccount(tx, username, sponsor ? await findSponsor(tx, sponsor) : null, dailyTokens);
        if (id === null) return null;
        await tx.query("INSERT INTO identities (user_id, provider, subject, password_hash) VALUES ($1, 'password', $2, $3)", [id, String(id), passwordHash]);
        return id;
      });
      if (userId === null) return reply.code(409).send({ error: "This name is taken." });
      await openSession(request, reply, userId);
      return reply.code(201).send({ username });
    },
  );

  app.post("/api/auth/login", { config: strictLimit, schema: { body: object({ username: USERNAME, password: text(MAX_PASSWORD) }) } }, async (request, reply) => {
    const { rows: [user] } = await db.query<{ id: number; username: string; password_hash: string }>(
      "SELECT id, username, password_hash FROM users JOIN identities ON user_id = id AND provider = 'password' WHERE lower(username) = lower($1)",
      [request.body.username],
    );
    if (!(await verify(user?.password_hash ?? (await dummyHash), request.body.password)) || !user) return reply.code(401).send({ error: "Wrong name or password." });
    await openSession(request, reply, user.id);
    return { username: user.username };
  });
}
