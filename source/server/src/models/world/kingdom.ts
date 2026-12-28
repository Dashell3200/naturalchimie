import { ofSchool, placeName, regionName } from "@naturalchimie/common/names.ts";
import { say } from "@naturalchimie/common/text.ts";
import { CAULDRON_PLACE } from "@naturalchimie/common/landmarks.ts";
import type { Kingdom, Way, WithNotices } from "@naturalchimie/common/contract.ts";
import { KNOWN_CHAIN } from "@naturalchimie/common/engine/grid.ts";
import { belongings, readyTimes } from "../player/belongings.ts";
import { isTrue, type Facts } from "./conditions.ts";
import { cupPlace } from "./cup.ts";
import type { Tx } from "../../core/db.ts";
import { dialogById } from "../quests/dialogData.ts";
import { availableDialogs, describeDialog } from "../quests/dialogs.ts";
import { enrolments, leavingOffer } from "./enrolment.ts";
import { readFacts } from "./facts.ts";
import { readData } from "./items.ts";
import { listShops } from "./merchants.ts";
import { forumAt } from "../community/forum.ts";
import { WHISTLE } from "../player/owl.ts";
import { closedReason, findPlace, guideAt, openPlaces, type Place } from "./places.ts";
import { maxEnergy } from "../player/energy.ts";
import { reread, type Player } from "../player/player.ts";
import { describeQuest, settleQuest } from "../quests/quests.ts";
import { ENROLMENT_PLACES, reputationList } from "./schools.ts";

const teleporters = readData<{ id: string }[]>("teleporters").map(({ id }) => belongings.find((b) => b.id === id)!);
/** Arrival point of each teleporter, according to Data.TELEPORTS. */
export const TELEPORT_TARGETS: Record<string, string> = { tpgu: CAULDRON_PLACE, tpap: "aphall", tpjz: "jzhome", tpgm: "gmsch", tpsk: "skshar" };
export const TELEPORT_HOURS = 4;
/** Last element of water, fire, earth and wind: what a Chronium contains. */
export const LAST_ELEMENTS = [15, 19, 23, 27];

/** Least tiring routes to every place that can be reached on foot. A closed place is shown, but cannot be crossed. */
export function findWays(start: Place, facts: Facts): Way[] {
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

export async function describe(tx: Tx, before: Player): Promise<WithNotices<Kingdom>> {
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

// An error in the data must stop the server at startup.
for (const place of [...Object.values(TELEPORT_TARGETS), ...Object.values(ENROLMENT_PLACES)]) findPlace(place);
