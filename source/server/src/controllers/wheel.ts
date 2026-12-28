import type { Spin, Wheel } from "@naturalchimie/common/contract.ts";
import type { Tx } from "../core/db.ts";
import type { AsPlayer } from "./asPlayer.ts";
import type { Player } from "../models/player/player.ts";
import type { App } from "../core/routes.ts";
import { readInventory } from "../models/player/wallet.ts";
import { OWL, requireWheel, spin } from "../models/world/wheel.ts";

export function registerWheel(app: App, asPlayer: AsPlayer) {
  const owls = async (tx: Tx, player: Player) => (await readInventory(tx, player.user_id))[OWL] ?? 0;

  app.get("/api/wheel", (request) =>
    asPlayer<Wheel>(request, async (tx, player) => {
      requireWheel(player);
      return { owls: await owls(tx, player) };
    }),
  );
  app.post("/api/wheel/spin", (request) =>
    asPlayer<Spin>(request, async (tx, player) => ({ ...(await spin(tx, player)), owls: await owls(tx, player) })),
  );
}
