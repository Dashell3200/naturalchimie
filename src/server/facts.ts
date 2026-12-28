import { deservesPhoto } from "./christmas.ts";
import type { Facts } from "./conditions.ts";
import { missedCup } from "./cup.ts";
import type { Tx } from "./db.ts";
import { wornFace } from "./face.ts";
import { parisDay } from "./calendar.ts";
import { readCurrentStep } from "./questSteps.ts";
import { rankOf } from "./ranks.ts";
import { readReputations } from "./schools.ts";
import { currentSeason } from "./seasons.ts";
import type { Player } from "./player.ts";
import { readInventory } from "./wallet.ts";

/** Chouettex relance les absents de la coupe le jeudi. */
const CUP_REMINDER_DAY = 4;

/** Lit tout ce que les conditions de l'archive peuvent demander sur un joueur. */
/** Souvenir de l'entité réveillée pendant la quête « Invité surprise » : un halo vert baigne chaque lieu jusqu'à la bonne recette. */
export const CTHULHU = "cthulo";

export async function readFacts(tx: Tx, player: Player): Promise<Facts> {
  const id = [player.user_id];
  const belongings = await tx.query<{ item: string }>("SELECT item FROM belongings WHERE user_id = $1", id);
  const ranks = await tx.query<{ category: string; points: number }>("SELECT category, points FROM recipe_ranks WHERE user_id = $1", id);
  const quests = await tx.query<{ quest: string }>("SELECT quest FROM quests_done WHERE user_id = $1", id);
  const { rows: [user] } = await tx.query<{ username: string; family: number }>(
    `SELECT username, (${wornFace("players")})[1] AS family FROM users JOIN players ON user_id = id WHERE id = $1`,
    id,
  );
  const weekday = new Date(parisDay()).getUTCDay();
  // « cupdon » : ce joueur n'a pas à être relancé pour la coupe. Vérifié seulement le jour du rappel.
  const owned = [...belongings.rows.map((r) => r.item), ...(weekday === CUP_REMINDER_DAY && !(await missedCup(tx, player)) ? ["cupdon"] : [])];
  return {
    username: user.username,
    family: user.family,
    school: player.school,
    grade: player.grade,
    gold: player.gold,
    tokens: player.tokens,
    reputations: await readReputations(tx, player.user_id),
    belongings: new Set(owned),
    ranks: new Map(ranks.rows.map((r) => [r.category, rankOf(r.points).level])),
    items: await readInventory(tx, player.user_id),
    quests: new Set(quests.rows.map((r) => r.quest)),
    quest: await readCurrentStep(tx, player.user_id),
    season: currentSeason(),
    weekday,
    photo: await deservesPhoto(tx, player),
  };
}
