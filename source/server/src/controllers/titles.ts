/** What players show on their own page: a title they won, and a dedication. */
import { say } from "@naturalchimie/common/text.ts";
import type { AsPlayer } from "./asPlayer.ts";
import { readTitles } from "../models/player/counters.ts";
import { MAX_DEDICATION } from "@naturalchimie/common/community.ts";
import { HttpError } from "../core/errors.ts";
import { spendSmileys } from "../models/community/forumPerks.ts";
import { requireVoice } from "../models/community/moderation.ts";
import { object, orNull, text, type App } from "../core/routes.ts";

export function registerTitles(app: App, asPlayer: AsPlayer) {
  app.post(
    "/api/me/title",
    { schema: { body: object({ title: orNull(text(20)) }) } },
    async (request) => {
      const { title } = request.body;
      await asPlayer(request, async (tx, player) => {
        const mine = await readTitles(tx, player.user_id);
        if (title !== null && !mine.some((g) => g.won.some((t) => t.id === title))) throw new HttpError(409, say("errors.notYourTitle"));
        await tx.query("UPDATE players SET title = $2 WHERE user_id = $1", [player.user_id, title]);
      });
    },
  );

  app.post(
    "/api/me/dedication",
    { schema: { body: object({ text: text(MAX_DEDICATION) }) } },
    async (request) => {
      const text = request.body.text.trim();
      await asPlayer(request, async (tx, player) => {
        requireVoice(player);
        await spendSmileys(tx, player, text);
        await tx.query("UPDATE players SET dedication = $2 WHERE user_id = $1", [player.user_id, text || null]);
      });
    },
  );
}
