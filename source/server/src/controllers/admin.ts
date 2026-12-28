/** Admin mode, to try the game at home. These routes only exist if the server is started with ADMIN_MODE=1. */
import { placeName } from "@naturalchimie/common/names.ts";
import { say } from "@naturalchimie/common/text.ts";
import { MIN_ADMIN_REPUTATION } from "@naturalchimie/common/limits.ts";
import type { AdminView } from "@naturalchimie/common/contract.ts";
import { HttpError } from "../core/errors.ts";
import { places, findPlace } from "../models/world/places.ts";
import type { AsPlayer } from "./asPlayer.ts";
import { maxEnergy } from "../models/player/energy.ts";
import { goTo, requireNoPlay } from "../models/player/player.ts";
import { completeQuest } from "../models/quests/quests.ts";
import { flag, integer, object, oneOf, text, type App } from "../core/routes.ts";
import { change } from "../models/player/wallet.ts";
import { recipeById } from "../models/world/recipes.ts";
import { changeReputation, isSchool, readReputations } from "../models/world/schools.ts";
import { MAX_GRADE } from "../models/player/progress.ts";

const MAX_REPUTATION = 20_000;

export function registerAdmin(app: App, asPlayer: AsPlayer) {
  const asAdmin: AsPlayer = (request, run) =>
    asPlayer(request, (tx, player) => {
      if (!player.admin) throw new HttpError(403, say("errors.adminOff"));
      return run(tx, player);
    });

  app.get("/api/admin", (request) =>
    asPlayer<AdminView>(request, async (tx, player) => ({
      on: player.admin,
      grade: player.grade,
      maxGrade: MAX_GRADE,
      place: player.place_id,
      places: places.map(({ id }) => ({ id, name: placeName(id) })),
      reputations: await readReputations(tx, player.user_id),
      maxReputation: MAX_REPUTATION,
    })),
  );

  app.post("/api/admin", { schema: { body: object({ on: flag }) } }, (request) =>
    asPlayer(request, async (tx, player) => {
      await tx.query("UPDATE players SET admin = $2 WHERE user_id = $1", [player.user_id, request.body.on]);
      if (!request.body.on) await tx.query("UPDATE players SET energy = least(energy, $2) WHERE user_id = $1", [player.user_id, await maxEnergy(tx, player.user_id)]);
    }),
  );

  app.post("/api/admin/grade", { schema: { body: object({ grade: integer(0, MAX_GRADE) }) } }, (request) =>
    asAdmin(request, async (tx, player) => {
      await change(tx, player.user_id, { xp: -player.xp }, "admin");
      await tx.query("UPDATE players SET grade = $2, grade_choice = NULL WHERE user_id = $1", [player.user_id, request.body.grade]);
    }),
  );

  app.post("/api/admin/place", { schema: { body: object({ place: oneOf(places.map((p) => p.id)) }) } }, (request) =>
    asAdmin(request, async (tx, player) => {
      await requireNoPlay(tx, player);
      await goTo(tx, player, findPlace(request.body.place).id);
    }),
  );

  app.post("/api/admin/recipes", (request) =>
    asAdmin(request, async (tx, player) => {
      await tx.query(
        `INSERT INTO player_recipes (user_id, recipe, known) SELECT $1, unnest($2::text[]), true
         ON CONFLICT (user_id, recipe) DO UPDATE SET known = true`,
        [player.user_id, [...recipeById.keys()]],
      );
    }),
  );

  app.post(
    "/api/admin/reputation",
    { schema: { body: object({ school: text(), points: integer(MIN_ADMIN_REPUTATION, MAX_REPUTATION) }) } },
    (request) =>
      asAdmin(request, async (tx, player) => {
        const { school, points } = request.body;
        if (!isSchool(school)) throw new HttpError(422, say("errors.unknownSchool"));
        await changeReputation(tx, player.user_id, { [school]: points - (await readReputations(tx, player.user_id))[school] }, "admin");
      }),
  );

  /** Fills in the steps of the followed quest. It still has to be validated, as usual. */
  app.post("/api/admin/quest", (request) =>
    asAdmin(request, async (tx, player) => {
      if (!(await completeQuest(tx, player.user_id))) throw new HttpError(409, say("errors.noQuest"));
    }),
  );
}
