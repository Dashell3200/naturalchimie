import { readBelongings } from "../player/belongings.ts";
import { deservesPhoto } from "./christmas.ts";
import type { Facts } from "./conditions.ts";
import { missedCup } from "./cup.ts";
import type { Tx } from "../../core/db.ts";
import { wornFace } from "../player/face.ts";
import { parisDay } from "../../core/calendar.ts";
import { readCurrentStep } from "../quests/questSteps.ts";
import { rankOf, readRanks } from "../player/ranks.ts";
import { readReputations } from "./schools.ts";
import { currentSeason } from "./seasons.ts";
import type { Player } from "../player/player.ts";
import { readInventory } from "../player/wallet.ts";

/** Chouettex nudges the cup's absentees on Thursday. */
const CUP_REMINDER_DAY = 4;

/** Memento of the entity awakened during the quest « Invité surprise »: a green halo bathes each place until the right recipe. */
export const CTHULHU = "cthulo";

/** Reads everything the archive's conditions can ask about a player. */
export async function readFacts(tx: Tx, player: Player): Promise<Facts> {
  const id = [player.user_id];
  const owned = await readBelongings(tx, player.user_id);
  const ranks = await readRanks(tx, player.user_id);
  const quests = await tx.query<{ quest: string }>("SELECT quest FROM quests_done WHERE user_id = $1", id);
  const { rows: [user] } = await tx.query<{ username: string; family: number }>(
    `SELECT username, (${wornFace("players")})[1] AS family FROM users JOIN players ON user_id = id WHERE id = $1`,
    id,
  );
  const weekday = new Date(parisDay()).getUTCDay();
  // « cupdon »: this player does not need to be nudged for the cup. Checked only on the reminder day.
  if (weekday === CUP_REMINDER_DAY && !(await missedCup(tx, player))) owned.add("cupdon");
  return {
    username: user.username,
    family: user.family,
    school: player.school,
    grade: player.grade,
    gold: player.gold,
    tokens: player.tokens,
    reputations: await readReputations(tx, player.user_id),
    belongings: owned,
    ranks: new Map(ranks.map((r) => [r.category, rankOf(r.points).level])),
    items: await readInventory(tx, player.user_id),
    quests: new Set(quests.rows.map((r) => r.quest)),
    quest: await readCurrentStep(tx, player.user_id),
    season: currentSeason(),
    weekday,
    photo: await deservesPhoto(tx, player),
  };
}
