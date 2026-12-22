/** Mode admin, pour essayer le jeu chez soi. Ces routes n'existent que si le serveur est lancé avec ADMIN_MODE=1. */
import type { FastifyInstance } from "fastify";
import { HttpError } from "./errors.ts";
import { places, findPlace } from "./places.ts";
import { completeQuest } from "./quests.ts";
import { recipeById } from "./recipes.ts";
import { changeReputation, isSchool, readReputations } from "./schools.ts";
import { change, goTo, maxEnergy, requireNoPlay, type AsPlayer } from "./wallet.ts";
import { xpNeeded } from "./progress.ts";

const MAX_GRADE = 15;
const MAX_REPUTATION = 20_000;

export function registerAdmin(app: FastifyInstance, asPlayer: AsPlayer) {
  const body = (properties: Record<string, object>) => ({
    schema: { body: { type: "object", required: Object.keys(properties), additionalProperties: false, properties } },
  });
  const asAdmin: AsPlayer = (request, run) =>
    asPlayer(request, (tx, player) => {
      if (!player.admin) throw new HttpError(403, "Activez d'abord le mode admin.");
      return run(tx, player);
    });

  app.get("/api/admin", (request) =>
    asPlayer(request, async (tx, player) => ({
      on: player.admin,
      grade: player.grade,
      maxGrade: MAX_GRADE,
      place: player.place_id,
      places: places.map(({ id, name }) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, "fr")),
      reputations: await readReputations(tx, player.user_id),
      maxReputation: MAX_REPUTATION,
    })),
  );

  app.post<{ Body: { on: boolean } }>("/api/admin", body({ on: { type: "boolean" } }), (request, reply) =>
    asPlayer(request, async (tx, player) => {
      await tx.query("UPDATE players SET admin = $2 WHERE user_id = $1", [player.user_id, request.body.on]);
      if (!request.body.on) await tx.query("UPDATE players SET energy = least(energy, $2) WHERE user_id = $1", [player.user_id, await maxEnergy(tx, player.user_id)]);
      return reply.code(204).send();
    }),
  );

  app.post<{ Body: { grade: number } }>("/api/admin/grade", body({ grade: { type: "integer", minimum: 0, maximum: MAX_GRADE } }), (request, reply) =>
    asAdmin(request, async (tx, player) => {
      await change(tx, player.user_id, { xp: -player.xp }, "admin");
      await tx.query("UPDATE players SET grade = $2, grade_choice = NULL WHERE user_id = $1", [player.user_id, request.body.grade]);
      return reply.code(204).send();
    }),
  );

  app.post<{ Body: { place: string } }>("/api/admin/place", body({ place: { type: "string", enum: places.map((p) => p.id) } }), (request, reply) =>
    asAdmin(request, async (tx, player) => {
      await requireNoPlay(tx, player);
      await goTo(tx, player, findPlace(request.body.place).id);
      return reply.code(204).send();
    }),
  );

  app.post("/api/admin/recipes", (request, reply) =>
    asAdmin(request, async (tx, player) => {
      await tx.query(
        `INSERT INTO player_recipes (user_id, recipe, known) SELECT $1, unnest($2::text[]), true
         ON CONFLICT (user_id, recipe) DO UPDATE SET known = true`,
        [player.user_id, [...recipeById.keys()]],
      );
      return reply.code(204).send();
    }),
  );

  app.post<{ Body: { school: string; points: number } }>(
    "/api/admin/reputation",
    body({ school: { type: "string" }, points: { type: "integer", minimum: -200, maximum: MAX_REPUTATION } }),
    (request, reply) =>
      asAdmin(request, async (tx, player) => {
        const { school, points } = request.body;
        if (!isSchool(school)) throw new HttpError(422, "Cette école n'existe pas.");
        await changeReputation(tx, player.user_id, { [school]: points - (await readReputations(tx, player.user_id))[school] }, "admin");
        return reply.code(204).send();
      }),
  );

  /** Remplit les étapes de la quête suivie. Il reste à la valider, comme d'habitude. */
  app.post("/api/admin/quest", (request, reply) =>
    asAdmin(request, async (tx, player) => {
      if (!(await completeQuest(tx, player.user_id))) throw new HttpError(409, "Vous ne suivez aucune quête.");
      return reply.code(204).send();
    }),
  );
}

// Le dernier niveau est celui qui ne demande plus d'expérience.
if (xpNeeded(MAX_GRADE) !== null || xpNeeded(MAX_GRADE - 1) === null) throw new Error("MAX_GRADE ne correspond pas aux niveaux du jeu.");
