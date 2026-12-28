/** What players show on their own page: a title they won, and a dedication. */
import type { FastifyInstance } from "fastify";
import type { AsPlayer } from "./asPlayer.ts";
import { readTitles } from "./counters.ts";
import { MAX_DEDICATION } from "../community.ts";
import { HttpError } from "./errors.ts";
import { spendSmileys } from "./forum.ts";
import { requireVoice } from "./moderation.ts";

export function registerTitles(app: FastifyInstance, asPlayer: AsPlayer) {
  app.post<{ Body: { title: string | null } }>(
    "/api/me/title",
    { schema: { body: { type: "object", required: ["title"], additionalProperties: false, properties: { title: { type: ["string", "null"], maxLength: 20 } } } } },
    async (request, reply) => {
      const { title } = request.body;
      await asPlayer(request, async (tx, player) => {
        const mine = await readTitles(tx, player.user_id);
        if (title !== null && !mine.some((g) => g.won.some((t) => t.id === title))) throw new HttpError(409, "Vous n'avez pas encore ce titre.");
        await tx.query("UPDATE players SET title = $2 WHERE user_id = $1", [player.user_id, title]);
      });
      return reply.code(204).send();
    },
  );

  app.post<{ Body: { text: string } }>(
    "/api/me/dedication",
    { schema: { body: { type: "object", required: ["text"], additionalProperties: false, properties: { text: { type: "string", maxLength: MAX_DEDICATION } } } } },
    async (request, reply) => {
      const text = request.body.text.trim();
      await asPlayer(request, async (tx, player) => {
        requireVoice(player);
        await spendSmileys(tx, player, text);
        await tx.query("UPDATE players SET dedication = $2 WHERE user_id = $1", [player.user_id, text || null]);
      });
      return reply.code(204).send();
    },
  );
}
