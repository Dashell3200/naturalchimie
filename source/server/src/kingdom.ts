import { amountOf, ofSchool, placeName, regionName } from "@naturalchimie/common/names.ts";
import { say } from "@naturalchimie/common/text.ts";
import { ITEM_USES } from "@naturalchimie/common/itemUses.ts";
import { CAULDRON_PLACE } from "@naturalchimie/common/landmarks.ts";
import type { Kingdom, Way, WithNotices, ItemUse } from "@naturalchimie/common/contract.ts";
import { KNOWN_CHAIN } from "@naturalchimie/common/engine/grid.ts";
import { belongings, readyTimes, spend } from "./belongings.ts";
import { openChristmasBall, openGift } from "./christmas.ts";
import { isTrue, type Facts } from "./conditions.ts";
import { cupPlace } from "./cup.ts";
import type { Tx } from "./db.ts";
import { dialogById } from "./dialogData.ts";
import { availableDialogs, describeDialog } from "./dialogs.ts";
import { enrolments, joinSchool, leaveSchool, leavingOffer } from "./enrolment.ts";
import { HttpError } from "./errors.ts";
import { readFacts } from "./facts.ts";
import { itemInfo, readData } from "./items.ts";
import { listShops } from "./merchants.ts";
import { forumAt } from "./forum.ts";
import { noticeTired, WHISTLE } from "./owl.ts";
import { closedReason, findPlace, guideAt, openPlaces, type Place } from "./places.ts";
import type { AsPlayer } from "./asPlayer.ts";
import { count } from "./counters.ts";
import { maxEnergy, recover } from "./energy.ts";
import { goTo, requireNoPlay, reread, type Player } from "./player.ts";
import type { Quantities } from "@naturalchimie/common/quantities.ts";
import { describeQuest, settleQuest } from "./quests.ts";
import { pick } from "./random.ts";
import { ITEM, object, type App } from "./routes.ts";
import { change } from "./wallet.ts";
import { ENROLMENT_PLACES, reputationList } from "./schools.ts";
import { openSurprise } from "./surprises.ts";

const teleporters = readData<{ id: string }[]>("teleporters").map(({ id }) => belongings.find((b) => b.id === id)!);
/** Arrival point of each teleporter, according to Data.TELEPORTS. */
const TELEPORT_TARGETS: Record<string, string> = { tpgu: CAULDRON_PLACE, tpap: "aphall", tpjz: "jzhome", tpgm: "gmsch", tpsk: "skshar" };
const TELEPORT_HOURS = 4;
/** Last element of water, fire, earth and wind: what a Chronium contains. */
const LAST_ELEMENTS = [15, 19, 23, 27];

/** Least tiring routes to every place that can be reached on foot. A closed place is shown, but cannot be crossed. */
function findWays(start: Place, facts: Facts): Way[] {
  const ways = new Map<string, Way>();
  const done = new Set<string>();
  for (let here: { id: string; cost: number } | undefined = { id: start.id, cost: 0 }; here; ) {
    const { id: from, cost } = here;
    done.add(from);
    for (const move of findPlace(from).moves) {
      if (done.has(move.to) || !isTrue(move.visible, facts)) continue;
      const target = findPlace(move.to);
      const known = ways.get(move.to);
      if (known && !known.blocked && known.cost <= cost + move.cost) continue;
      const visit = guideAt(target, facts);
      const blocked = visit ? dialogById.get(visit)!.name ?? say("events.someoneAtDoor") : closedReason(target, facts) ?? (isTrue(move.condition, facts) ? null : say("errors.pathClosed"));
      if (known && blocked) continue;
      ways.set(move.to, { id: move.to, name: placeName(target.id), cost: cost + move.cost, blocked, visit, from, road: move.road });
    }
    here = [...ways.values()].filter((w) => !w.blocked && !done.has(w.id)).sort((a, b) => a.cost - b.cost)[0];
  }
  return [...ways.values()];
}

async function describe(tx: Tx, before: Player): Promise<WithNotices<Kingdom>> {
  const { active, notices } = await settleQuest(tx, before);
  const player = await reread(tx, before); // a finished quest may have given kubors
  const facts = await readFacts(tx, player);
  const place = findPlace(player.place_id);
  const resting = await readyTimes(tx, player.user_id, TELEPORT_HOURS);
  const { rows: best } = await tx.query<{ place_id: string; level: number }>("SELECT place_id, max(level) AS level FROM plays WHERE user_id = $1 AND status = 'finished' GROUP BY place_id", [player.user_id]);
  /** null until the player has discovered the element by playing there. */
  const rareElements = ({ id, game }: Place) => game.chain.map((element, i) => ((best.find((b) => b.place_id === id)?.level ?? 0) > KNOWN_CHAIN + i ? `Elt(${element})` : null));
  return {
    energy: player.energy,
    maxEnergy: await maxEnergy(tx, player.user_id),
    place: {
      id: place.id,
      name: placeName(place.id),
      description: place.bare ? null : say(`places.${place.id}.description`),
      ground: say("events.ground", { school: ofSchool(place.school) }),
      region: regionName(place.region),
      rareElements: rareElements(place),
      belt: place.game.belt,
      cauldron: place.cauldron,
      forum: forumAt(place.id),
      canRest: place.rest !== null && isTrue(place.rest, facts),
      playBlocked: closedReason(place, facts),
    },
    ways: findWays(place, facts),
    map: openPlaces.map((p) => ({ id: p.id, name: placeName(p.id), school: p.school, position: p.position, belt: p.game.belt, rareElements: rareElements(p) })),
    cupPlace: cupPlace(),
    /** The means to get going again when tired: vigour potions, and the whistle to call Chouettex. */
    potions: facts.items.Pa ?? 0,
    canCallChouettex: facts.belongings.has(WHISTLE),
    shops: listShops(player, facts),
    enrolments: enrolments(player, facts),
    leaving: leavingOffer(player),
    people: availableDialogs(player, facts, active).map(describeDialog),
    quest: active && describeQuest(active, player, facts),
    notices,
    reputations: reputationList(facts.reputations),
    teleporters: teleporters
      .filter((t) => facts.belongings.has(t.id))
      .map((t) => ({ ...t, readyAt: resting.get(t.id)?.toISOString() ?? null })),
  };
}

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

// An error in the data must stop the server at startup.
for (const place of [...Object.values(TELEPORT_TARGETS), ...Object.values(ENROLMENT_PLACES)]) findPlace(place);
