import { randomBytes } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { GameConfig } from "../engine/game.ts";
import { replay } from "../engine/replay.ts";
import type { ServerConfig } from "./config.ts";
import { transaction, type Db, type Tx } from "./db.ts";
import { HttpError } from "./errors.ts";
import { gameConfig, placeName, RULES_VERSION } from "./places.ts";

const MAX_DROPS = 20_000;

type PlayRow = {
  id: number;
  place_id: string;
  config: GameConfig;
  seed: string;
  drops: string;
  status: "active" | "finished" | "abandoned";
  score: number | null;
  level: number | null;
};

const publicPlay = (p: PlayRow) => ({
  id: p.id,
  place: placeName(p.place_id),
  config: p.config,
  seed: p.seed,
  drops: p.drops,
  status: p.status,
  score: p.score,
  level: p.level,
});

/** Remet la réserve quotidienne à niveau, sans jamais retirer de pyram, et verrouille le joueur. */
async function lockPlayer(tx: Tx, userId: number, dailyTokens: number) {
  await tx.query(
    `UPDATE players SET tokens = greatest(tokens, $2), tokens_refilled_on = (now() AT TIME ZONE 'Europe/Paris')::date
     WHERE user_id = $1 AND tokens_refilled_on < (now() AT TIME ZONE 'Europe/Paris')::date`,
    [userId, dailyTokens],
  );
  const { rows } = await tx.query<{ tokens: number; place_id: string }>(
    "SELECT tokens, place_id FROM players WHERE user_id = $1 FOR UPDATE",
    [userId],
  );
  return rows[0];
}

const activePlay = async (db: Db | Tx, userId: number) =>
  (await db.query<PlayRow>("SELECT * FROM plays WHERE user_id = $1 AND status = 'active'", [userId])).rows[0];

export function registerPlays(
  app: FastifyInstance,
  db: Db,
  config: ServerConfig,
  requireUser: (request: FastifyRequest) => Promise<number>,
) {
  const idParam = { type: "object", properties: { id: { type: "integer", minimum: 1 } } };

  const lockPlay = async (tx: Tx, userId: number, id: number) => {
    const { rows } = await tx.query<PlayRow>("SELECT * FROM plays WHERE id = $1 AND user_id = $2 FOR UPDATE", [id, userId]);
    if (!rows[0]) throw new HttpError(404, "Partie introuvable.");
    return rows[0];
  };

  app.get("/api/me", async (request) => {
    const userId = await requireUser(request);
    const player = await transaction(db, (tx) => lockPlayer(tx, userId, config.dailyTokens));
    const { rows } = await db.query<{ username: string }>("SELECT username FROM users WHERE id = $1", [userId]);
    const play = await activePlay(db, userId);
    return {
      username: rows[0].username,
      tokens: player.tokens,
      dailyTokens: config.dailyTokens,
      place: placeName(player.place_id),
      activePlay: play ? publicPlay(play) : null,
    };
  });

  app.get("/api/me/export", async (request, reply) => {
    const userId = await requireUser(request);
    const one = async (sql: string) => (await db.query(sql, [userId])).rows;
    reply.header("content-disposition", 'attachment; filename="naturalchimie-donnees.json"');
    return {
      account: (await one("SELECT username, email, role, created_at FROM users WHERE id = $1"))[0],
      player: (await one("SELECT place_id, grade, xp, gold, tokens FROM players WHERE user_id = $1"))[0],
      sessions: await one("SELECT created_at, expires_at FROM sessions WHERE user_id = $1"),
      plays: await one("SELECT place_id, drops, status, score, level, started_at, ended_at FROM plays WHERE user_id = $1 ORDER BY id"),
    };
  });

  app.post("/api/plays", async (request, reply) => {
    const userId = await requireUser(request);
    const play = await transaction(db, async (tx) => {
      const player = await lockPlayer(tx, userId, config.dailyTokens);
      // Un double clic retrouve la partie en cours et ne débite rien.
      const existing = await activePlay(tx, userId);
      if (existing) return existing;
      if (player.tokens < 1) throw new HttpError(409, "Vous n'avez plus de pyram. Revenez demain !");
      await tx.query("UPDATE players SET tokens = tokens - 1 WHERE user_id = $1", [userId]);
      const { rows } = await tx.query<PlayRow>(
        "INSERT INTO plays (user_id, place_id, rules_version, config, seed) VALUES ($1, $2, $3, $4, $5) RETURNING *",
        [userId, player.place_id, RULES_VERSION, gameConfig(player.place_id), randomBytes(16).toString("hex")],
      );
      return rows[0];
    });
    return reply.code(201).send(publicPlay(play));
  });

  /** Ajoute des coups. `from` est leur position, ce qui rend un nouvel envoi sans effet. */
  app.post<{ Params: { id: number }; Body: { from: number; drops: string } }>(
    "/api/plays/:id/drops",
    {
      schema: {
        params: idParam,
        body: {
          type: "object",
          required: ["from", "drops"],
          additionalProperties: false,
          properties: { from: { type: "integer", minimum: 0 }, drops: { type: "string", pattern: "^[A-X]{1,500}$" } },
        },
      },
    },
    async (request) => {
      const userId = await requireUser(request);
      const { from, drops } = request.body;
      return transaction(db, async (tx) => {
        const play = await lockPlay(tx, userId, request.params.id);
        const known = play.drops.slice(from, from + drops.length);
        if (from > play.drops.length || !drops.startsWith(known)) {
          throw new HttpError(409, "Cette partie a continué ailleurs. Rechargez la page.");
        }
        const all = play.drops.slice(0, from) + drops;
        if (all.length <= play.drops.length) return publicPlay(play);
        if (play.status !== "active") throw new HttpError(409, "Cette partie est terminée.");
        if (all.length > MAX_DROPS) throw new HttpError(422, "Partie trop longue.");

        let game;
        try {
          game = replay(play.config, play.seed, all);
        } catch {
          throw new HttpError(422, "Coup refusé par le serveur.");
        }
        const { over, score, level } = game.state;
        const { rows } = await tx.query<PlayRow>(
          over
            ? "UPDATE plays SET drops = $2, status = 'finished', score = $3, level = $4, ended_at = now() WHERE id = $1 RETURNING *"
            : "UPDATE plays SET drops = $2 WHERE id = $1 RETURNING *",
          over ? [play.id, all, score, level] : [play.id, all],
        );
        return publicPlay(rows[0]);
      });
    },
  );

  app.post<{ Params: { id: number } }>("/api/plays/:id/abandon", { schema: { params: idParam } }, async (request) => {
    const userId = await requireUser(request);
    return transaction(db, async (tx) => {
      const play = await lockPlay(tx, userId, request.params.id);
      if (play.status !== "active") return publicPlay(play);
      const { rows } = await tx.query<PlayRow>("UPDATE plays SET status = 'abandoned', ended_at = now() WHERE id = $1 RETURNING *", [play.id]);
      return publicPlay(rows[0]);
    });
  });

  app.get<{ Params: { username: string } }>("/api/players/:username", async (request) => {
    const { rows } = await db.query<{ id: number; username: string; created_at: Date }>(
      "SELECT id, username, created_at FROM users WHERE lower(username) = lower($1)",
      [request.params.username],
    );
    const user = rows[0];
    if (!user) throw new HttpError(404, "Ce joueur n'existe pas.");
    const [stats, recent] = await Promise.all([
      db.query<{ games: number; best: number | null }>(
        "SELECT count(*) AS games, max(score) AS best FROM plays WHERE user_id = $1 AND status = 'finished'",
        [user.id],
      ),
      db.query<PlayRow & { ended_at: Date }>(
        "SELECT * FROM plays WHERE user_id = $1 AND status = 'finished' ORDER BY ended_at DESC LIMIT 10",
        [user.id],
      ),
    ]);
    return {
      username: user.username,
      since: user.created_at,
      games: stats.rows[0].games,
      best: stats.rows[0].best,
      recent: recent.rows.map((p) => ({
        id: p.id,
        place: placeName(p.place_id),
        score: p.score,
        bestElement: p.config.chain[p.level! - 1],
        endedAt: p.ended_at,
      })),
    };
  });
}
