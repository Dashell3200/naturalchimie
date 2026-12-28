import { placeName } from "@naturalchimie/common/names.ts";
import { say } from "@naturalchimie/common/text.ts";
import { randomBytes } from "node:crypto";
import type { Play, PlayReport } from "@naturalchimie/common/contract.ts";
import type { Game, GameConfig } from "@naturalchimie/common/engine/game.ts";
import { ACTIONS, replay } from "@naturalchimie/common/engine/replay.ts";
import { owns } from "./belongings.ts";
import { extraElement, goldenElements } from "./classRace.ts";
import { remindBeginner } from "./owl.ts";
import { cupPerks, cupWeek, isCupPlay, REPUTATION_BONUS } from "./cup.ts";
import type { Tx } from "./db.ts";
import { HttpError } from "./errors.ts";
import { readFacts } from "./facts.ts";
import type { AsPlayer } from "./asPlayer.ts";
import { count, reach } from "./counters.ts";
import type { Player } from "./player.ts";
import { addQuantities, negate, type Quantities } from "@naturalchimie/common/quantities.ts";
import { currentQuest, questPlay, recordPlay, scoreTarget, type ActiveQuest } from "./quests.ts";
import { byId, integer, object, pattern, type App } from "./routes.ts";
import { change, readBelt, readInventory } from "./wallet.ts";
import { allowsBelt, closedReason, findPlace, gameConfig, RULES_VERSION, type PlayChanges } from "./places.ts";
import { drawGains, prepareGrade, SPIRIT_EFFECTS, type Gains } from "./progress.ts";
import { changeReputation, readReputations, reputationGains } from "./schools.ts";
import { seasonChanges } from "./seasons.ts";
import { thankSponsor } from "./sponsors.ts";

const MAX_ACTIONS = 20_000;
/** The Portable Alchemical Aurifier: a score to beat slightly above average, and extra kubors. These two numbers were chosen for this remake. */
const GOLD_MAKER = { belonging: "apa", ratio: 1.1, bonus: 0.5 };

type PlayRow = {
  id: number;
  place_id: string;
  config: GameConfig;
  seed: string;
  actions: string;
  status: "active" | "finished" | "abandoned";
  score: number | null;
  level: number | null;
  gains: Gains | null;
  quest: string | null;
  quest_goal: number | null;
  quest_report: PlayReport | null;
  cup_week: number | null;
  gold_score: number | null;
};

export const publicPlay = (p: PlayRow): Play => ({
  id: p.id,
  place: placeName(p.place_id),
  placeId: p.place_id,
  config: p.config,
  seed: p.seed,
  actions: p.actions,
  status: p.status,
  score: p.score,
  level: p.level,
  gains: p.gains,
  questReport: p.quest_report,
  isCup: p.cup_week !== null,
  goldScore: p.gold_score,
});

export const activePlay = async (tx: Tx, userId: number) =>
  (await tx.query<PlayRow>("SELECT * FROM plays WHERE user_id = $1 AND status = 'active'", [userId])).rows[0];

const tally = (items: (string | null)[]): Quantities => {
  const quantities: Quantities = {};
  for (const item of items) if (item) quantities[item] = (quantities[item] ?? 0) + 1;
  return quantities;
};

/** Takes the belt items out of the inventory; unused ones come back at the end of the play. */
async function takeBelt(tx: Tx, player: Player, changes: PlayChanges[], isCup: boolean, cause: string): Promise<string[]> {
  if (!isCup && !beltAllowed(player.place_id, changes)) return [];
  const stock = await readInventory(tx, player.user_id);
  const taken = (await readBelt(tx, player)).filter((item): item is string => item !== null && (stock[item] = (stock[item] ?? 0) - 1) >= 0);
  await change(tx, player.user_id, negate(tally(taken)), cause);
  return taken;
}

const returnBelt = async (tx: Tx, userId: number, play: PlayRow, game: Game) => {
  if (!play.config.lentBelt) await change(tx, userId, tally(game.state.belt), `belt:${play.id}`);
};

/** Title counters: magic items taken out of the belt and elements brought back. */
const OBJECT_COUNTERS: Record<string, string> = {
  Dynamit: "adyn", "Grenade(0)": "agren", "Grenade(1)": "agren", "Grenade(2)": "agrte", MentorHand: "apick", Patchinko: "apick",
  Dollyxir: "adolly", RazKroll: "araz", Wombat: "awomb", Skater: "apelu", Slide: "aslid",
};
const GAIN_COUNTERS: Record<string, string> = {
  "Elt(11)": "eor", "Elt(15)": "eabys", "Elt(19)": "emag", "Elt(23)": "eprim", "Elt(27)": "evort", Pumpkin: "pumpk", NowelBall: "xmbn",
};
const kindOf = (item: string) => item.replace(/\(.*/, "");
async function countPlay(tx: Tx, userId: number, play: PlayRow, { state }: Game, gains: Gains) {
  const counts: Quantities = { skat: state.broken.skats, block: state.broken.blocks };
  const add = (counter: string | undefined, n: number) => counter && (counts[counter] = (counts[counter] ?? 0) + n);
  for (const item of play.config.lentBelt ? [] : play.config.belt.filter((_, i) => state.belt[i] === null)) {
    add("obj", 1);
    add(OBJECT_COUNTERS[item] ?? OBJECT_COUNTERS[kindOf(item)], 1);
  }
  for (const [item, n] of Object.entries(gains.items)) add(GAIN_COUNTERS[item] ?? GAIN_COUNTERS[kindOf(item)], n);
  await count(tx, userId, counts);
  if (state.best < state.config.chain.length) return;
  const { rows: [{ places }] } = await tx.query<{ places: number }>(
    "SELECT count(DISTINCT place_id)::int AS places FROM (SELECT place_id FROM plays WHERE user_id = $1 AND status = 'finished' AND level = $2 UNION SELECT $3) AS revealed",
    [userId, state.config.chain.length, play.place_id],
  );
  await reach(tx, userId, "chaine", places);
}

/** A quest can lend its own belt, or decide whether the player's is allowed. */
const beltAllowed = (place: string, changes: PlayChanges[]) =>
  !changes.some((c) => c.lentBelt) && (changes.findLast((c) => c.belt !== undefined)?.belt ?? allowsBelt(place));

/** What the ongoing festival and the followed quest change in the next play. */
export function nextPlay(player: Player, active: ActiveQuest | null) {
  const quest = questPlay(active, player.place_id);
  return { quest, changes: [...seasonChanges(findPlace(player.place_id)), ...(quest ? [quest.changes] : [])] };
}

export function registerPlays(app: App, asPlayer: AsPlayer) {
  const lockPlay = async (tx: Tx, userId: number, id: number) => {
    const { rows } = await tx.query<PlayRow>("SELECT * FROM plays WHERE id = $1 AND user_id = $2 FOR UPDATE", [id, userId]);
    if (!rows[0]) throw new HttpError(404, say("errors.unknownPlay"));
    return rows[0];
  };

  app.post("/api/plays", async (request, reply) => {
    const play = await asPlayer(request, async (tx, player) => {
      const userId = player.user_id;
      // A double click finds the play in progress and charges nothing.
      const existing = await activePlay(tx, userId);
      if (existing) return existing;
      const blocker = closedReason(findPlace(player.place_id), await readFacts(tx, player));
      if (blocker) throw new HttpError(409, blocker);
      if (player.tokens < 1) throw new HttpError(409, say("errors.noPyram"));
      const { rows: [{ id }] } = await tx.query<{ id: number }>("SELECT nextval(pg_get_serial_sequence('plays', 'id')) AS id");
      await change(tx, userId, { tokens: -1 }, `play:${id}`);
      const { quest, changes } = nextPlay(player, await currentQuest(tx, userId));
      const isCup = isCupPlay(player, quest !== null);
      const belt = await takeBelt(tx, player, changes, isCup, `belt:${id}`);
      const playConfig = gameConfig(player.place_id, belt, changes, quest?.goal);
      const hasGoldMaker = !playConfig.mode && (await owns(tx, userId, GOLD_MAKER.belonging));
      const { rows } = await tx.query<PlayRow>(
        `INSERT INTO plays (id, user_id, place_id, rules_version, config, seed, quest, quest_goal, cup_week, cup_school, gold_score)
         OVERRIDING SYSTEM VALUE VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING *`,
        [
          id, userId, player.place_id, RULES_VERSION, playConfig, randomBytes(16).toString("hex"),
          quest?.quest ?? null, quest?.index ?? null, isCup ? cupWeek() : null, isCup ? player.school : null,
          hasGoldMaker ? await scoreTarget(tx, userId, GOLD_MAKER.ratio) : null,
        ],
      );
      return rows[0];
    });
    return reply.code(201).send(publicPlay(play));
  });

  /** Closes the play and gives its rewards, only once: the play's row is locked. */
  const finish = async (tx: Tx, player: Player, play: PlayRow, actions: string, game: Game) => {
    const userId = player.user_id;
    const { rows: [spirit] } = await tx.query<{ bonus: number }>(
      "SELECT count(*) AS bonus FROM player_effects WHERE user_id = $1 AND effect = ANY($2) AND expires_at > now()",
      [userId, SPIRIT_EFFECTS],
    );
    const report = play.quest ? await recordPlay(tx, userId, play.id, play.quest, play.quest_goal!, game.state) : null;
    const gains = drawGains(game.state, report?.items ?? {}, player, play.place_id, Math.min(1, spirit.bonus) + (await extraElement(tx, player)), {
      counts: play.cup_week !== null,
      bonus: (await cupPerks(tx, player)).has("best") ? REPUTATION_BONUS : 1,
    });
    if (play.gold_score !== null && game.state.score >= play.gold_score) {
      gains.golden = { gold: Math.round(gains.gold * GOLD_MAKER.bonus), items: await goldenElements(tx, player, play.config.chain.slice(0, game.state.best)) };
      gains.gold += gains.golden.gold;
      gains.items = addQuantities(gains.items, gains.golden.items);
    }
    await returnBelt(tx, userId, play, game);
    await change(tx, userId, { ...gains.items, xp: gains.xp, gold: gains.gold }, `gains:${play.id}`);
    await changeReputation(tx, userId, gains.reputation, `gains:${play.id}`);
    gains.standing = reputationGains(await readReputations(tx, userId), gains.reputation);
    await prepareGrade(tx, userId);
    await countPlay(tx, userId, play, game, gains);
    await thankSponsor(tx, userId);
    await remindBeginner(tx, player, (await currentQuest(tx, userId))?.quest.id ?? null);
    return tx.query<PlayRow>(
      // A play finished after the cup week arrives too late.
      `UPDATE plays SET actions = $2, status = 'finished', score = $3, level = $4, gains = $5, quest_report = $6, ended_at = now(),
         cup_week = CASE WHEN cup_week = $7 THEN cup_week END WHERE id = $1 RETURNING *`,
      [play.id, actions, game.state.score, game.state.best, gains, report, cupWeek()],
    );
  };

  /** Appends actions. `from` is their position, which makes a resend have no effect. */
  app.post(
    "/api/plays/:id/actions",
    { schema: { params: byId, body: object({ from: integer(0), actions: pattern(ACTIONS) }) } },
    (request) =>
      asPlayer(request, async (tx, player) => {
        const { from, actions } = request.body;
        const play = await lockPlay(tx, player.user_id, request.params.id);
        const known = play.actions.slice(from, from + actions.length);
        if (from > play.actions.length || !actions.startsWith(known)) {
          throw new HttpError(409, say("errors.playMoved"));
        }
        const all = play.actions.slice(0, from) + actions;
        if (all.length <= play.actions.length) return publicPlay(play);
        if (play.status !== "active") throw new HttpError(409, say("errors.playOver"));
        if (all.length > MAX_ACTIONS) throw new HttpError(422, say("errors.playTooLong"));

        let game;
        try {
          game = replay(play.config, play.seed, all);
        } catch {
          throw new HttpError(422, say("errors.badMove"));
        }
        const { rows } = game.state.over
          ? await finish(tx, player, play, all, game)
          : await tx.query<PlayRow>("UPDATE plays SET actions = $2 WHERE id = $1 RETURNING *", [play.id, all]);
        return publicPlay(rows[0]);
      }),
  );

  app.post("/api/plays/:id/abandon", { schema: { params: byId } }, (request) =>
    asPlayer(request, async (tx, player) => {
      const play = await lockPlay(tx, player.user_id, request.params.id);
      if (play.status !== "active") return publicPlay(play);
      await returnBelt(tx, player.user_id, play, replay(play.config, play.seed, play.actions));
      const { rows } = await tx.query<PlayRow>("UPDATE plays SET status = 'abandoned', ended_at = now() WHERE id = $1 RETURNING *", [play.id]);
      return publicPlay(rows[0]);
    }),
  );
}
