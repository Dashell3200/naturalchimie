import { say } from "@naturalchimie/common/text.ts";
import { MAX_LOTS } from "@naturalchimie/common/limits.ts";
import type { Purchase } from "@naturalchimie/common/contract.ts";
import { parisDay } from "../core/calendar.ts";
import { HttpError } from "../core/errors.ts";
import { integer, ITEM, object, text, type App } from "../core/routes.ts";
import type { AsPlayer } from "./asPlayer.ts";
import { count } from "../models/player/counters.ts";
import { change } from "../models/player/wallet.ts";
import { openShop, showShop, deliver } from "../models/world/merchants.ts";

export function registerMerchants(app: App, asPlayer: AsPlayer) {
  const params = object({ id: text(20) });
  const quantity = integer(1, MAX_LOTS);

  app.get("/api/shops/:id", { schema: { params } }, (request) =>
    asPlayer(request, (tx, player) => showShop(tx, player, request.params.id)),
  );

  app.post("/api/shops/:id/buy", { schema: { params, body: object({ product: ITEM, quantity }) } }, (request) =>
    asPlayer<Purchase>(request, async (tx, player) => {
      const { id } = request.params;
      const { quantity } = request.body;
      const found = (await openShop(tx, player, id)).products.find((p) => p.product.id === request.body.product);
      if (!found) throw new HttpError(404, say("errors.notSold"));
      const { product, owned, locked, left } = found;
      if (owned) throw new HttpError(409, say("errors.alreadyOwned"));
      if (locked) throw new HttpError(409, locked);
      if (quantity > (product.type === "art" ? product.max : 1)) throw new HttpError(422, say("errors.tooManyAtOnce", { n: product.max }));
      if (left !== null && quantity > left) throw new HttpError(409, say("errors.soldOut"));
      const cause = `shop:${id}:${product.id}`;
      await change(tx, player.user_id, { tokens: -product.tokens * quantity, gold: -product.gold * quantity }, cause);
      if (product.wants) await change(tx, player.user_id, Object.fromEntries(product.wants.map((w) => [w.item, -w.quantity])), cause);
      const received = await deliver(tx, player, product, quantity, cause);
      await tx.query(
        `INSERT INTO purchases (user_id, merchant, product, day, quantity) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (user_id, merchant, product, day) DO UPDATE SET quantity = purchases.quantity + excluded.quantity`,
        [player.user_id, id, product.id, parisDay(), quantity],
      );
      return { received, shop: await showShop(tx, player, id) };
    }),
  );

  /** `quantity` counts batches: five green potions form a single batch. */
  app.post("/api/shops/:id/sell", { schema: { params, body: object({ item: ITEM, quantity }) } }, (request) =>
    asPlayer<Purchase>(request, async (tx, player) => {
      const { id } = request.params;
      const { item, quantity } = request.body;
      const offer = (await openShop(tx, player, id)).merchant.buys.find((b) => b.item === item);
      if (!offer) throw new HttpError(409, say("errors.notBought"));
      const gold = offer.gold * quantity;
      await change(tx, player.user_id, { [item]: -offer.lot * quantity, gold }, `sell:${id}`);
      await count(tx, player.user_id, { ksell: gold });
      return { received: say("events.kubors", { n: gold }), shop: await showShop(tx, player, id) };
    }),
  );
}
