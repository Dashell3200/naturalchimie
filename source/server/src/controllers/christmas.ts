import { say } from "@naturalchimie/common/text.ts";
import type { Photo, ItemUse } from "@naturalchimie/common/contract.ts";
import { HOUR_MS } from "../core/calendar.ts";
import { HttpError } from "../core/errors.ts";
import type { AsPlayer } from "./asPlayer.ts";
import { sendGift } from "../models/player/gifts.ts";
import { findUser } from "../models/player/player.ts";
import { object, USERNAME, type App } from "../core/routes.ts";
import { change } from "../models/player/wallet.ts";
import { SNOWMAN } from "../models/world/christmas.ts";

export function registerChristmas(app: App, asPlayer: AsPlayer) {
  /** Throws a snowball: the target turns into a snowman. */
  app.post(
    "/api/items/throw",
    { schema: { body: object({ to: USERNAME }) } },
    (request) =>
      asPlayer<ItemUse>(request, async (tx, player) => {
        const target = await findUser(tx, request.body.to);
        if (target.id === player.user_id) throw new HttpError(409, say("errors.throwElsewhere"));
        const { rowCount: isBlocked } = await tx.query("SELECT 1 FROM player_blocks WHERE user_id = $1 AND blocked_id = $2", [target.id, player.user_id]);
        if (isBlocked) throw new HttpError(403, say("errors.wontPlay"));
        await change(tx, player.user_id, { SnowBall: -1 }, "throw");
        const { rowCount } = await tx.query(
          `INSERT INTO player_effects AS e (user_id, effect, expires_at, face) SELECT user_id, $2, $3, $4::int || face[2:] FROM players WHERE user_id = $1
           ON CONFLICT (user_id, effect) DO UPDATE SET expires_at = excluded.expires_at, face = excluded.face WHERE e.expires_at <= now()`,
          [target.id, SNOWMAN.effect, new Date(Date.now() + SNOWMAN.hours * HOUR_MS), SNOWMAN.family],
        );
        if (!rowCount) throw new HttpError(409, say("errors.alreadySnowman", { name: target.username }));
        const { rows: [me] } = await tx.query<{ username: string }>("SELECT username FROM users WHERE id = $1", [player.user_id]);
        await sendGift(tx, [target.id], "snowball", { thrower: me.username, counts: { xmsm: 1 } });
        return { text: say("events.snowmanHit", { name: target.username, hours: SNOWMAN.hours }), items: {} };
      }),
  );

  app.get("/api/photos", (request) =>
    asPlayer<Photo[]>(request, async (tx, player) => {
      const { rows } = await tx.query<Omit<Photo, "at"> & { taken_at: Date }>(
        "SELECT id, avatar, year, taken_at, won_on IS NOT NULL AS won FROM christmas_photos WHERE user_id = $1 ORDER BY id DESC LIMIT 200",
        [player.user_id],
      );
      return rows.map(({ taken_at, ...photo }) => ({ ...photo, at: taken_at.toISOString() }));
    }),
  );
}
