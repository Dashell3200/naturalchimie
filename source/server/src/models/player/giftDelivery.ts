/** Delivery of gifts won while away (end of the cup, class rewards) and announcement of reputation rises. */
import { recipeWon, reputationName, schoolName } from "@naturalchimie/common/names.ts";
import { say, type Text } from "@naturalchimie/common/text.ts";
import { SNOWMAN } from "../world/christmas.ts";
import type { School } from "@naturalchimie/common/schools.ts";
import { acquire } from "./belongings.ts";
import { count, describeTitle } from "./counters.ts";
import type { Gift } from "./gifts.ts";
import type { Notice } from "@naturalchimie/common/contract.ts";
import type { Player } from "./player.ts";
import { addQuantities, type Quantities } from "@naturalchimie/common/quantities.ts";
import { change } from "./wallet.ts";
import type { Tx } from "../../core/db.ts";
import { drawUnknownRecipes, learnRecipe } from "./progress.ts";
import { changeReputation, type Reputations } from "../world/schools.ts";

/** Announcement made to the player, based on the start of the cause: « class:award » comes from the class. */
const ANNOUNCEMENTS: Record<string, { title: Text; text: Text }> = {
  class: { title: say("events.gift.class.title"), text: say("events.gift.class.text") },
  photo: { title: say("events.gift.photo.title"), text: say("events.gift.photo.text") },
  cup: { title: say("events.gift.cup.title"), text: say("events.gift.cup.text") },
};

/** Delivers pending gifts. As with quests, the response to the player must contain the announcements. */
export async function claimGifts(tx: Tx, player: Player): Promise<Notice[]> {
  const { rows } = await tx.query<{ cause: string; gift: Gift }>(
    "WITH taken AS (DELETE FROM gifts WHERE user_id = $1 RETURNING *) SELECT cause, gift FROM taken ORDER BY id",
    [player.user_id],
  );
  const ranks = new Map(rows.flatMap(({ cause, gift }): [School, number][] => (gift.rank === undefined ? [] : [[cause.split(":")[1] as School, gift.rank]])));
  const notices: Notice[] = [...ranks].map(([school, rank]) => ({
    text: say("events.newRank", { rank: reputationName(rank), school: schoolName(school) }),
  }));
  for (const [kind, announcement] of Object.entries(ANNOUNCEMENTS)) {
    const gifts = rows.filter((r) => r.cause.startsWith(`${kind}:`));
    if (gifts.length > 0) notices.push({ ...announcement, ...(await receive(tx, player, gifts)) });
  }
  const owls = rows.filter((r) => r.cause.startsWith("sponsor:"));
  if (owls.length > 0) {
    await receive(tx, player, owls);
    // The postman owl announces them itself, wherever the player is.
    await acquire(tx, player.user_id, "gfcall");
  }
  for (const { gift: { thrower } } of rows) {
    if (thrower) notices.push({ title: say("events.snowballedTitle"), text: say("events.snowballed", { name: thrower, hours: SNOWMAN.hours }) });
  }
  for (const { gift: { title } } of rows) if (title) notices.push({ text: describeTitle(title) });
  const counts = rows.flatMap(({ gift }) => (gift.counts ? [gift.counts] : []));
  for (const amounts of counts) await count(tx, player.user_id, amounts);
  // A counter can earn a title, announced right away.
  return counts.length ? [...notices, ...(await claimGifts(tx, player))] : notices;
}

async function receive(tx: Tx, player: Player, gifts: { cause: string; gift: Gift }[]) {
  let all: Quantities = {};
  const reputation: Partial<Reputations> = {};
  const rewards: Text[] = [];
  for (const { cause, gift } of gifts) {
    if (gift.items) {
      await change(tx, player.user_id, gift.items, cause);
      all = addQuantities(all, gift.items);
    }
    if (gift.reputation) {
      await changeReputation(tx, player.user_id, gift.reputation, cause);
      for (const [school, points] of Object.entries(gift.reputation) as [School, number][]) reputation[school] = (reputation[school] ?? 0) + points;
    }
    const recipe = gift.recipe ?? (gift.randomRecipe && (await drawUnknownRecipes(tx, player, 1, gift.randomRecipe))[0]?.id);
    if (recipe) {
      await learnRecipe(tx, player.user_id, recipe);
      rewards.push(recipeWon(recipe));
    }
  }
  const { tokens, ...items } = all;
  if (tokens) rewards.unshift(say("events.pyrams", { n: tokens }));
  for (const [school, points] of Object.entries(reputation)) rewards.push(say("events.reputationPoints", { n: points, school: schoolName(school as School) }));
  return { rewards, items };
}
