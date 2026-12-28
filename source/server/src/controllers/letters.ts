import { say } from "@naturalchimie/common/text.ts";
import type { Letter } from "@naturalchimie/common/contract.ts";
import { HttpError } from "../core/errors.ts";
import { messagesSeen } from "../models/player/owl.ts";
import { byId, flag, object, type App } from "../core/routes.ts";
import type { AsPlayer } from "./asPlayer.ts";
import type { Row } from "../models/community/letters.ts";

export function registerLetters(app: App, asPlayer: AsPlayer) {
  app.get("/api/letters/:id", { schema: { params: byId } }, (request) =>
    asPlayer<Letter>(request, async (tx, player) => {
      const { rows: [letter] } = await tx.query<Row>("UPDATE letters SET read_at = coalesce(read_at, now()) WHERE user_id = $1 AND id = $2 RETURNING *", [player.user_id, request.params.id]);
      if (!letter) throw new HttpError(404, say("errors.goneMessage"));
      await messagesSeen(tx, player.user_id);
      return { ...letter.told, at: letter.created_at.toISOString(), archived: letter.archived };
    }),
  );

  app.post("/api/letters/:id/archive", { schema: { params: byId, body: object({ archived: flag }) } }, async (request) => {
    await asPlayer(request, async (tx, player) => {
      const { rowCount } = await tx.query("UPDATE letters SET archived = $3 WHERE user_id = $1 AND id = $2", [player.user_id, request.params.id, request.body.archived]);
      if (!rowCount) throw new HttpError(404, say("errors.goneMessage"));
    });
  });

  app.delete("/api/letters/:id", { schema: { params: byId } }, async (request) => {
    await asPlayer(request, async (tx, player) => {
      const { rowCount } = await tx.query("DELETE FROM letters WHERE user_id = $1 AND id = $2", [player.user_id, request.params.id]);
      if (!rowCount) throw new HttpError(404, say("errors.goneMessage"));
    });
  });
}
