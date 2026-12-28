import { placeName } from "@naturalchimie/common/names.ts";
import type { Play, PlayReport } from "@naturalchimie/common/contract.ts";
import type { Game, GameConfig } from "@naturalchimie/common/engine/game.ts";
import type { Tx } from "../../core/db.ts";
import { count, reach } from "../player/counters.ts";
import type { Player } from "../player/player.ts";
import { negate, type Quantities } from "@naturalchimie/common/quantities.ts";
import { questPlay, type ActiveQuest } from "../quests/quests.ts";
import { change, readBelt, readInventory } from "../player/wallet.ts";
import { allowsBelt, findPlace, type PlayChanges } from "./places.ts";
import type { Gains } from "../player/progress.ts";
import { seasonChanges } from "./seasons.ts";

export const MAX_ACTIONS = 20_000;
/** The Portable Alchemical Aurifier: a score to beat slightly above average, and extra kubors. These two numbers were chosen for this remake. */
export const GOLD_MAKER = { belonging: "apa", ratio: 1.1, bonus: 0.5 };

export type PlayRow = {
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
export async function takeBelt(tx: Tx, player: Player, changes: PlayChanges[], isCup: boolean, cause: string): Promise<string[]> {
  if (!isCup && !beltAllowed(player.place_id, changes)) return [];
  const stock = await readInventory(tx, player.user_id);
  const taken = (await readBelt(tx, player)).filter((item): item is string => item !== null && (stock[item] = (stock[item] ?? 0) - 1) >= 0);
  await change(tx, player.user_id, negate(tally(taken)), cause);
  return taken;
}

export const returnBelt = async (tx: Tx, userId: number, play: PlayRow, game: Game) => {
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
export async function countPlay(tx: Tx, userId: number, play: PlayRow, { state }: Game, gains: Gains) {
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
