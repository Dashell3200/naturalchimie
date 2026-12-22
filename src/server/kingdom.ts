import type { FastifyInstance } from "fastify";
import { ofSchool } from "../schoolNames.ts";
import { isTrue, readFacts, type Condition, type Facts } from "./conditions.ts";
import type { Tx } from "./db.ts";
import { HttpError } from "./errors.ts";
import { itemInfo, readData } from "./items.ts";
import { listShops } from "./merchants.ts";
import { closedReason, findPlace, places, playBlocker } from "./places.ts";
import {
  changeReputation, ENROLMENT_PLACES, isSchool, leavingCost, leavingLoss, readReputations, reputationList, reputationRank, SCHOOLS, welcomeReputation, type School,
} from "./schools.ts";
import { openSurprise } from "./surprises.ts";
import { change, maxEnergy, recover, type AsPlayer, type Player } from "./wallet.ts";

const regions = readData<{ id: number; school: School; name: string }[]>("regions");
const teleporters = readData<{ id: string; name: string; description: string }[]>("teleporters");
/** Arrivée de chaque téléporteur, d'après Data.TELEPORTS. */
const TELEPORT_TARGETS: Record<string, string> = { tpgu: "gucaul", tpap: "aphall", tpjz: "jzhome", tpgm: "gmsch", tpsk: "skshar" };
const TELEPORT_HOURS = 4;
/** Les portes ouvertes envoient les nouveaux depuis la Grande Place, sans fatigue. */
const OPEN_DAYS_PLACE = "agoraa";
/** Le gardien du donjon s'occupe des départs. */
const LEAVING_PLACE = "kirvie";

/** Lieux qu'on peut un jour atteindre à pied. L'archive en contient d'autres, restés fermés à tous. */
const openPlaces = (() => {
  const reached = new Set([OPEN_DAYS_PLACE]);
  const isClosedForever = (c: Condition | null) => c !== null && "test" in c && c.test === "disable";
  for (const id of reached) for (const m of findPlace(id).moves) if (!isClosedForever(m.condition)) reached.add(m.to);
  return places.filter((p) => reached.has(p.id));
})();

const requireNoPlay = async (tx: Tx, player: Player) => {
  const { rowCount } = await tx.query("SELECT 1 FROM plays WHERE user_id = $1 AND status = 'active'", [player.user_id]);
  if (rowCount) throw new HttpError(409, "Terminez d'abord votre partie en cours.");
};
const goTo = (tx: Tx, player: Player, place: string) => tx.query("UPDATE players SET place_id = $2 WHERE user_id = $1", [player.user_id, place]);

const isNewcomer = (player: Player) => player.school === "gu" && player.schools_left === 0;

/** Écoles proposées ici : celle du lieu, ou toutes aux portes ouvertes pour un premier choix. */
function enrolments(player: Player, facts: Facts) {
  if (player.school !== "gu") return [];
  return (Object.entries(ENROLMENT_PLACES) as [School, string][])
    .filter(([, place]) => place === player.place_id || (isNewcomer(player) && player.place_id === OPEN_DAYS_PLACE))
    .map(([id]) => ({
      id,
      name: SCHOOLS[id],
      blocked: reputationRank(facts.reputations[id]) >= 0 ? null : `Il vous faut au moins la réputation « Neutre » auprès ${ofSchool(id)}.`,
    }));
}

async function describe(tx: Tx, player: Player) {
  const facts = await readFacts(tx, player);
  const place = findPlace(player.place_id);
  const { rows } = await tx.query<{ item: string; ready_at: Date | null }>(
    "SELECT item, used_at + make_interval(hours => $2) AS ready_at FROM belongings WHERE user_id = $1 AND item LIKE 'tp%'",
    [player.user_id, TELEPORT_HOURS],
  );
  return {
    energy: player.energy,
    maxEnergy: await maxEnergy(tx, player.user_id),
    place: {
      id: place.id,
      name: place.name,
      description: place.description,
      ground: `terrain ${ofSchool(place.school)}`,
      region: regions[place.region].name,
      rareElements: place.game.chain.map((id) => `Elt(${id})`),
      belt: place.game.belt,
      cauldron: place.cauldron,
      canRest: place.rest !== null && isTrue(place.rest, facts),
      playBlocked: playBlocker(place, facts),
    },
    moves: place.moves
      .filter((m) => isTrue(m.visible, facts))
      .map((m) => ({ id: m.to, name: findPlace(m.to).name, cost: m.cost, blocked: closedReason(findPlace(m.to), facts) })),
    map: openPlaces.map((p) => ({ id: p.id, name: p.name, school: p.school, position: p.position, links: p.moves.map((m) => m.to), closed: closedReason(p, facts) !== null })),
    shops: listShops(player, facts),
    enrolments: enrolments(player, facts),
    leaving: player.place_id === LEAVING_PLACE && player.school !== "gu" ? { school: SCHOOLS[player.school], cost: leavingCost(player.schools_left) } : null,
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
  const after = async (tx: Tx, player: Player) =>
    describe(tx, (await tx.query<Player>("SELECT * FROM players WHERE user_id = $1", [player.user_id])).rows[0]);

  app.get("/api/kingdom", (request) => asPlayer(request, describe));

  app.post<{ Body: { to: string } }>("/api/move", body("to"), (request) =>
    asPlayer(request, async (tx, player) => {
      await requireNoPlay(tx, player);
      const facts = await readFacts(tx, player);
      const move = findPlace(player.place_id).moves.find((m) => m.to === request.body.to && isTrue(m.visible, facts));
      if (!move) throw new HttpError(409, "Aucun chemin n'y mène directement.");
      const target = findPlace(move.to);
      const reason = closedReason(target, facts) ?? (isTrue(move.condition, facts) ? null : "Ce chemin est fermé.");
      if (reason) throw new HttpError(409, reason);
      const { rowCount } = await tx.query("UPDATE players SET energy = energy - $2 WHERE user_id = $1 AND energy >= $2", [player.user_id, move.cost]);
      if (!rowCount) throw new HttpError(409, "Vous êtes trop fatigué pour bouger. Reposez-vous, buvez une potion de vigueur ou revenez demain.");
      await goTo(tx, player, target.id);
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
      await requireNoPlay(tx, player);
      const { school } = request.body;
      const offer = enrolments(player, await readFacts(tx, player)).find((e) => e.id === school);
      if (!isSchool(school) || !offer) throw new HttpError(409, "Vous ne pouvez pas vous inscrire à cette école ici.");
      if (offer.blocked) throw new HttpError(409, offer.blocked);
      await tx.query("UPDATE players SET school = $2, place_id = $3 WHERE user_id = $1", [player.user_id, school, ENROLMENT_PLACES[school]]);
      if (isNewcomer(player)) await changeReputation(tx, player.user_id, welcomeReputation(school), `join:${school}`);
      return after(tx, player);
    }),
  );

  app.post("/api/school/leave", (request) =>
    asPlayer(request, async (tx, player) => {
      await requireNoPlay(tx, player);
      const { school, user_id } = player;
      if (school === "gu") throw new HttpError(409, "Vous n'avez pas d'école.");
      if (player.place_id !== LEAVING_PLACE) throw new HttpError(409, "Pour quitter votre école, parlez au gardien du Donjon K.");
      const points = (await readReputations(tx, user_id))[school];
      await change(tx, user_id, { gold: -leavingCost(player.schools_left) }, `leave:${school}`);
      await changeReputation(tx, user_id, { [school]: leavingLoss(points) }, `leave:${school}`);
      await tx.query("UPDATE players SET school = 'gu', schools_left = schools_left + 1 WHERE user_id = $1", [user_id]);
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
      if (!action || !["refill", "ceat", "open", "sopen"].includes(action)) throw new HttpError(422, "Cet objet ne s'utilise pas ainsi.");
      await change(tx, player.user_id, { [item]: -1 }, `use:${item}`);
      if (action === "refill") {
        await recover(tx, player.user_id);
        return { text: "Vous récupérez tous vos points de déplacement.", items: {} };
      }
      if (action === "ceat") {
        await tx.query("UPDATE players SET energy = energy + 1 WHERE user_id = $1", [player.user_id]);
        return { text: "Vous récupérez un point de déplacement.", items: {} };
      }
      return openSurprise(tx, player, action === "sopen" ? 1 : 0);
    }),
  );
}

// Une erreur dans les données doit arrêter le serveur au démarrage.
for (const place of [...Object.values(TELEPORT_TARGETS), ...Object.values(ENROLMENT_PLACES), OPEN_DAYS_PLACE, LEAVING_PLACE]) findPlace(place);
