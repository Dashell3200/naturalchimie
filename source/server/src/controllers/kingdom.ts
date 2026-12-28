import { amountOf } from "@naturalchimie/common/names.ts";
import { say } from "@naturalchimie/common/text.ts";
import { ITEM_USES } from "@naturalchimie/common/itemUses.ts";
import type { ItemUse } from "@naturalchimie/common/contract.ts";
import { spend } from "../models/player/belongings.ts";
import { openChristmasBall, openGift } from "../models/world/christmas.ts";
import { isTrue } from "../models/world/conditions.ts";
import type { Tx } from "../core/db.ts";
import { joinSchool, leaveSchool } from "../models/world/enrolment.ts";
import { HttpError } from "../core/errors.ts";
import { readFacts } from "../models/world/facts.ts";
import { itemInfo } from "../models/world/items.ts";
import { noticeTired } from "../models/player/owl.ts";
import { closedReason, findPlace } from "../models/world/places.ts";
import type { AsPlayer } from "./asPlayer.ts";
import { count } from "../models/player/counters.ts";
import { maxEnergy, recover } from "../models/player/energy.ts";
import { goTo, requireNoPlay, reread, type Player } from "../models/player/player.ts";
import type { Quantities } from "@naturalchimie/common/quantities.ts";
import { pick } from "../core/random.ts";
import { ITEM, object, type App } from "../core/routes.ts";
import { change } from "../models/player/wallet.ts";
import { openSurprise } from "../models/world/surprises.ts";
import { TELEPORT_TARGETS, TELEPORT_HOURS, LAST_ELEMENTS, findWays, describe } from "../models/world/kingdom.ts";

export function registerKingdom(app: App, asPlayer: AsPlayer) {
  /** Returns the kingdom as it is after the action. */
  const after = async (tx: Tx, player: Player) => describe(tx, await reread(tx, player));

  app.get("/api/kingdom", (request) => asPlayer(request, describe));

  app.post("/api/move", { schema: { body: object({ to: ITEM }) } }, (request) =>
    asPlayer(request, async (tx, player) => {
      await requireNoPlay(tx, player);
      const facts = await readFacts(tx, player);
      const way = findWays(findPlace(player.place_id), facts).find((w) => w.id === request.body.to);
      if (!way) throw new HttpError(409, say("errors.noPath"));
      if (way.blocked) throw new HttpError(409, way.blocked);
      const { rowCount } = await tx.query("UPDATE players SET energy = energy - $2 WHERE user_id = $1 AND energy >= $2", [player.user_id, way.cost]);
      if (!rowCount) throw new HttpError(409, say("errors.tired"));
      await goTo(tx, player, way.id);
      await noticeTired(tx, player.user_id);
      return after(tx, player);
    }),
  );

  app.post("/api/teleport", { schema: { body: object({ teleporter: ITEM }) } }, (request) =>
    asPlayer(request, async (tx, player) => {
      await requireNoPlay(tx, player);
      const { teleporter } = request.body;
      if (!Object.hasOwn(TELEPORT_TARGETS, teleporter)) throw new HttpError(422, say("errors.unknownTeleporter"));
      const target = TELEPORT_TARGETS[teleporter];
      const reason = closedReason(findPlace(target), await readFacts(tx, player));
      if (reason) throw new HttpError(409, reason);
      if (!(await spend(tx, player.user_id, teleporter, TELEPORT_HOURS))) throw new HttpError(409, say("errors.teleporterResting", { hours: TELEPORT_HOURS }));
      await goTo(tx, player, target);
      return after(tx, player);
    }),
  );

  app.post("/api/rest", (request) =>
    asPlayer(request, async (tx, player) => {
      const { rest } = findPlace(player.place_id);
      if (!rest || !isTrue(rest, await readFacts(tx, player))) throw new HttpError(409, say("errors.cannotRest"));
      await recover(tx, player.user_id);
      return after(tx, player);
    }),
  );

  app.post("/api/school/join", { schema: { body: object({ school: ITEM }) } }, (request) =>
    asPlayer(request, async (tx, player) => {
      await joinSchool(tx, player, request.body.school);
      return after(tx, player);
    }),
  );

  app.post("/api/school/leave", (request) =>
    asPlayer(request, async (tx, player) => {
      await leaveSchool(tx, player);
      return after(tx, player);
    }),
  );

  /** Uses an inventory item outside of a play. */
  app.post("/api/items/use", { schema: { body: object({ item: ITEM }) } }, (request) =>
    asPlayer<ItemUse>(request, async (tx, player) => {
      const { item } = request.body;
      const action = itemInfo(item)?.action;
      const max = await maxEnergy(tx, player.user_id);
      if ((action === "refill" || action === "ceat") && player.energy >= max) throw new HttpError(409, say("errors.rested"));
      if (!action || !(ITEM_USES as readonly string[]).includes(action)) throw new HttpError(422, say("errors.unusable"));
      await change(tx, player.user_id, { [item]: -1 }, `use:${item}`);
      if (action === "refill") {
        await count(tx, player.user_id, { opa: 1 });
        await recover(tx, player.user_id);
        return { text: say("events.energyFull"), items: {} };
      }
      if (action === "ceat") {
        await count(tx, player.user_id, { xmch: 1 });
        await tx.query("UPDATE players SET energy = energy + 1 WHERE user_id = $1", [player.user_id]);
        return { text: say("events.energyOne"), items: {} };
      }
      if (action === "kexplode") {
        const items: Quantities = {};
        for (let i = 0; i < 2; i++) {
          const shard = `Elt(${pick(LAST_ELEMENTS)})`;
          items[shard] = (items[shard] ?? 0) + 1;
        }
        await change(tx, player.user_id, items, `use:${item}`);
        return { text: say("events.chronium", { items: { sayAll: Object.entries(items).map(([id, n]) => amountOf(n, id)) } }), items };
      }
      if (action === "bopen") return openChristmasBall(tx, player);
      if (action === "gopen") return openGift(tx, player);
      return openSurprise(tx, player, action === "sopen" ? 1 : 0);
    }),
  );
}
