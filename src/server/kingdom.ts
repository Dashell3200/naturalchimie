import { randomInt } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { KNOWN_CHAIN } from "../engine/grid.ts";
import { ofSchool } from "../schoolNames.ts";
import { openChristmasBall, openGift } from "./christmas.ts";
import { isTrue, type Facts } from "./conditions.ts";
import { cupPlace } from "./cup.ts";
import type { Tx } from "./db.ts";
import { dialogById } from "./dialogData.ts";
import { availableDialogs, describeDialog } from "./dialogs.ts";
import { enrolments, joinSchool, leaveSchool, leavingOffer } from "./enrolment.ts";
import { HttpError } from "./errors.ts";
import { readFacts } from "./facts.ts";
import { itemInfo, itemName, readData } from "./items.ts";
import { listShops } from "./merchants.ts";
import { forumAt } from "./forum.ts";
import { noticeTired } from "./owl.ts";
import { closedReason, findPlace, guideAt, openPlaces, type Place } from "./places.ts";
import type { AsPlayer } from "./asPlayer.ts";
import { count } from "./counters.ts";
import { maxEnergy, recover } from "./energy.ts";
import { goTo, requireNoPlay, reread, type Player } from "./player.ts";
import type { Quantities } from "../quantities.ts";
import { describeQuest, settleQuest } from "./quests.ts";
import { change } from "./wallet.ts";
import { ENROLMENT_PLACES, reputationList, type School } from "./schools.ts";
import { openSurprise } from "./surprises.ts";

const regions = readData<{ id: number; school: School; name: string }[]>("regions");
const teleporters = readData<{ id: string; name: string; description: string }[]>("teleporters");
/** Arrivée de chaque téléporteur, d'après Data.TELEPORTS. */
const TELEPORT_TARGETS: Record<string, string> = { tpgu: "gucaul", tpap: "aphall", tpjz: "jzhome", tpgm: "gmsch", tpsk: "skshar" };
const TELEPORT_HOURS = 4;
/** Dernier élément de l'eau, du feu, de la terre et du vent : ce que contient un Chronium. */
const LAST_ELEMENTS = [15, 19, 23, 27];

export type Way = {
  id: string; name: string;
  /** Points de déplacement depuis le lieu actuel, étapes comprises. */
  cost: number;
  blocked: string | null;
  /** Dialogue de celui qui reçoit les visiteurs d'un lieu fermé. On y va sans fatigue, le temps de la conversation. */
  visit: string | null;
  /** Étape précédente du trajet : le lieu actuel pour un voisin. */
  from: string;
  /** Chemin dessiné depuis l'étape précédente. */
  road: [number, number][] | null;
};
/** Trajets les moins fatigants vers tous les lieux qu'on peut atteindre à pied. Un lieu fermé est montré, sans qu'on puisse le traverser. */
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
      const blocked = visit ? dialogById.get(visit)!.name || "Quelqu'un vous attend à l'entrée." : closedReason(target, facts) ?? (isTrue(move.condition, facts) ? null : "Ce chemin est fermé.");
      if (known && blocked) continue;
      ways.set(move.to, { id: move.to, name: target.name, cost: cost + move.cost, blocked, visit, from, road: move.road });
    }
    here = [...ways.values()].filter((w) => !w.blocked && !done.has(w.id)).sort((a, b) => a.cost - b.cost)[0];
  }
  return [...ways.values()];
}

async function describe(tx: Tx, before: Player) {
  const { active, notices } = await settleQuest(tx, before);
  const player = await reread(tx, before); // une quête terminée a pu donner des kubors
  const facts = await readFacts(tx, player);
  const place = findPlace(player.place_id);
  const { rows } = await tx.query<{ item: string; ready_at: Date | null }>(
    "SELECT item, used_at + make_interval(hours => $2) AS ready_at FROM belongings WHERE user_id = $1 AND item LIKE 'tp%'",
    [player.user_id, TELEPORT_HOURS],
  );
  const { rows: best } = await tx.query<{ place_id: string; level: number }>("SELECT place_id, max(level) AS level FROM plays WHERE user_id = $1 AND status = 'finished' GROUP BY place_id", [player.user_id]);
  /** null tant que le joueur n'a pas découvert l'élément en jouant là. */
  const rareElements = ({ id, game }: Place) => game.chain.map((element, i) => ((best.find((b) => b.place_id === id)?.level ?? 0) > KNOWN_CHAIN + i ? `Elt(${element})` : null));
  return {
    energy: player.energy,
    maxEnergy: await maxEnergy(tx, player.user_id),
    place: {
      id: place.id,
      name: place.name,
      description: place.description,
      ground: `terrain ${ofSchool(place.school)}`,
      region: regions[place.region].name,
      rareElements: rareElements(place),
      belt: place.game.belt,
      cauldron: place.cauldron,
      forum: forumAt(place.id),
      canRest: place.rest !== null && isTrue(place.rest, facts),
      playBlocked: closedReason(place, facts),
    },
    ways: findWays(place, facts),
    map: openPlaces.map((p) => ({ id: p.id, name: p.name, school: p.school, position: p.position, belt: p.game.belt, rareElements: rareElements(p) })),
    cupPlace: cupPlace(),
    /** De quoi repartir quand on est fatigué : potions de vigueur, et sifflet pour appeler Chouettex. */
    potions: facts.items.Pa ?? 0,
    canCallChouettex: facts.belongings.has("siflex"),
    shops: listShops(player, facts),
    enrolments: enrolments(player, facts),
    leaving: leavingOffer(player),
    people: availableDialogs(player, facts, active).map(describeDialog),
    quest: active && describeQuest(active, player, facts),
    notices,
    reputations: reputationList(facts.reputations),
    teleporters: teleporters
      .filter((t) => facts.belongings.has(t.id))
      .map((t) => ({ ...t, readyAt: rows.find((r) => r.item === t.id && r.ready_at && r.ready_at > new Date())?.ready_at ?? null })),
  };
}

export function registerKingdom(app: FastifyInstance, asPlayer: AsPlayer) {
  const body = (name: string) => ({
    schema: { body: { type: "object", required: [name], additionalProperties: false, properties: { [name]: { type: "string", maxLength: 40 } } } },
  });
  /** Renvoie le royaume tel qu'il est après l'action. */
  const after = async (tx: Tx, player: Player) => describe(tx, await reread(tx, player));

  app.get("/api/kingdom", (request) => asPlayer(request, describe));

  app.post<{ Body: { to: string } }>("/api/move", body("to"), (request) =>
    asPlayer(request, async (tx, player) => {
      await requireNoPlay(tx, player);
      const facts = await readFacts(tx, player);
      const way = findWays(findPlace(player.place_id), facts).find((w) => w.id === request.body.to);
      if (!way) throw new HttpError(409, "Aucun chemin n'y mène.");
      if (way.blocked) throw new HttpError(409, way.blocked);
      const { rowCount } = await tx.query("UPDATE players SET energy = energy - $2 WHERE user_id = $1 AND energy >= $2", [player.user_id, way.cost]);
      if (!rowCount) throw new HttpError(409, "Vous êtes trop fatigué pour bouger. Reposez-vous, buvez une potion de vigueur ou revenez demain.");
      await goTo(tx, player, way.id);
      await noticeTired(tx, player.user_id);
      return after(tx, player);
    }),
  );

  app.post<{ Body: { teleporter: string } }>("/api/teleport", body("teleporter"), (request) =>
    asPlayer(request, async (tx, player) => {
      await requireNoPlay(tx, player);
      const target = TELEPORT_TARGETS[request.body.teleporter];
      if (!target) throw new HttpError(422, "Ce téléporteur n'existe pas.");
      const reason = closedReason(findPlace(target), await readFacts(tx, player));
      if (reason) throw new HttpError(409, reason);
      const { rowCount } = await tx.query(
        `UPDATE belongings SET used_at = now()
         WHERE user_id = $1 AND item = $2 AND (used_at IS NULL OR used_at + make_interval(hours => $3) <= now())`,
        [player.user_id, request.body.teleporter, TELEPORT_HOURS],
      );
      if (!rowCount) throw new HttpError(409, `Un téléporteur ne sert qu'une fois toutes les ${TELEPORT_HOURS} heures.`);
      await goTo(tx, player, target);
      return after(tx, player);
    }),
  );

  app.post("/api/rest", (request) =>
    asPlayer(request, async (tx, player) => {
      const { rest } = findPlace(player.place_id);
      if (!rest || !isTrue(rest, await readFacts(tx, player))) throw new HttpError(409, "Vous ne pouvez pas vous reposer ici.");
      await recover(tx, player.user_id);
      return after(tx, player);
    }),
  );

  app.post<{ Body: { school: string } }>("/api/school/join", body("school"), (request) =>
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

  /** Utilise un objet de l'inventaire hors d'une partie. */
  app.post<{ Body: { item: string } }>("/api/items/use", body("item"), (request) =>
    asPlayer(request, async (tx, player) => {
      const { item } = request.body;
      const action = itemInfo(item)?.action;
      const max = await maxEnergy(tx, player.user_id);
      if ((action === "refill" || action === "ceat") && player.energy >= max) throw new HttpError(409, "Vous êtes déjà en pleine forme.");
      if (!action || !["refill", "ceat", "open", "sopen", "bopen", "gopen", "kexplode"].includes(action)) throw new HttpError(422, "Cet objet ne s'utilise pas ainsi.");
      await change(tx, player.user_id, { [item]: -1 }, `use:${item}`);
      if (action === "refill") {
        await count(tx, player.user_id, { opa: 1 });
        await recover(tx, player.user_id);
        return { text: "Vous récupérez tous vos points de déplacement.", items: {} };
      }
      if (action === "ceat") {
        await count(tx, player.user_id, { xmch: 1 });
        await tx.query("UPDATE players SET energy = energy + 1 WHERE user_id = $1", [player.user_id]);
        return { text: "Vous récupérez un point de déplacement.", items: {} };
      }
      if (action === "kexplode") {
        const items: Quantities = {};
        for (let i = 0; i < 2; i++) {
          const shard = `Elt(${LAST_ELEMENTS[randomInt(LAST_ELEMENTS.length)]})`;
          items[shard] = (items[shard] ?? 0) + 1;
        }
        await change(tx, player.user_id, items, `use:${item}`);
        return { text: `Le Chronium se brise : ${Object.entries(items).map(([id, n]) => `${n} × ${itemName(id)}`).join(" et ")}.`, items };
      }
      if (action === "bopen") return openChristmasBall(tx, player);
      if (action === "gopen") return openGift(tx, player);
      return openSurprise(tx, player, action === "sopen" ? 1 : 0);
    }),
  );
}

// Une erreur dans les données doit arrêter le serveur au démarrage.
for (const place of [...Object.values(TELEPORT_TARGETS), ...Object.values(ENROLMENT_PLACES)]) findPlace(place);
