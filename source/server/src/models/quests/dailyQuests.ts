/**
 * Daily quests of the schools. Their texts, their eight types and their base rewards come from the archive;
 * the draw itself was in the lost server code and has been rewritten.
 */
import { say } from "@naturalchimie/common/text.ts";
import { placeName, schoolName } from "@naturalchimie/common/names.ts";
import type { Facts } from "../world/conditions.ts";
import { readData } from "../world/items.ts";
import { closedReason, openPlaces } from "../world/places.ts";
import type { Quest, QuestGoal, QuestStory } from "./questSteps.ts";
import { pick, seeded } from "../../core/random.ts";
import { isForbidden, recipeById, recipes } from "../world/recipes.ts";
import { OPPONENTS } from "../world/schools.ts";
import type { Quantities } from "@naturalchimie/common/quantities.ts";

/** How many ways there are to tell each type of quest. */
const variants = readData<number[]>("dailyVariants");

// Data.hx: rewards of a randomly drawn quest, before the effect of difficulty.
const BASE = { xp: 12, gold: 80, reputation: 6 };
const REWARD_FACTORS = [1, 1.5, 2];
const SCORE_RATIOS = [1.2, 1.5, 1.8];
/** Requested quantities, from the most common to the rarest of a place's elements. */
const ELEMENTS: { common: [number, number]; rare: number; rareCount: number }[] = [
  { common: [5, 4], rare: 0, rareCount: 0 },
  { common: [6, 4], rare: 1, rareCount: 2 },
  { common: [7, 4], rare: 2, rareCount: 3 },
];
/** Types from the archive. */
const TYPE = { createThere: 0, create: 1, scoreThere: 2, score: 3, chain: 4, lentRecipe: 5, transmute: 6, repeatRecipe: 7 };
/** Vorace's quest always asks for a score to beat in a specific place. */
const ALWAYS_SCORE = "vora";

const difficultyOf = (quest: Quest) => (quest.id === ALWAYS_SCORE ? 2 : "abc".indexOf(quest.id.at(-1)!));

/** The same quest all day for a given player: refusing it does not allow drawing another one. */
export function drawDailyQuest(quest: Quest, userId: number, day: string, facts: Facts, known: Set<string>): QuestStory {
  const rng = seeded(`${userId} ${quest.id} ${day}`);
  const pickOne = <T>(list: T[]) => pick(list, rng);
  const difficulty = difficultyOf(quest);

  const place = pickOne(openPlaces.filter((p) => p.game.mode === "dft" && !closedReason(p, facts)));
  const allowed = recipes.filter((r) => !r.questOnly && !r.flash && !isForbidden(r, facts.school) && r.needs.every((n) => n.item.startsWith("Elt(")));
  const lent = allowed.filter((r) => r.sources.some((s) => s.way === "random" && s.weight >= [200, 100, 1][difficulty]));
  const mine = allowed.filter((r) => known.has(r.id));
  const products = mine.filter((r) => r.result.type === "add" && !r.result.item.includes("null"));

  const types = Object.values(TYPE).filter((t) => {
    if (quest.id === ALWAYS_SCORE) return t === TYPE.scoreThere;
    if (t === TYPE.transmute) return products.length > 0;
    return t !== TYPE.repeatRecipe || mine.length > 0;
  });
  const type = pickOne(types);
  const variant = rng.next(variants[type]);

  const elements = (): Quantities => {
    const { common, rare, rareCount } = ELEMENTS[difficulty];
    const wanted: Quantities = { [`Elt(${4 + rng.next(3)})`]: common[0] + rng.next(4), "Elt(7)": common[1] + rng.next(3) };
    if (rareCount) wanted[type === TYPE.createThere ? `Elt(${place.game.chain[rng.next(rare)]})` : `Elt(${pickOne([12, 16, 20, 24])})`] = rareCount;
    return wanted;
  };
  const recipe = pickOne(type === TYPE.lentRecipe ? lent : type === TYPE.transmute ? products : mine.length ? mine : lent);
  const times = 2 + difficulty;
  const values = {
    zone: placeName(place.id),
    pos: say(`daily.position.${difficulty}`),
    recipe: say("daily.recipe", { recipe: recipe.name }),
    x: times,
    sch: facts.school === "gu" ? say("daily.ourSchool") : schoolName(facts.school),
    opp: schoolName(OPPONENTS[facts.school] ?? "ap"),
  };
  const tell = (part: "name" | "begin" | "title" | "end") => say(`daily.${type}.${variant}.${part}`, values);

  const goal = (): QuestGoal => {
    const title = tell("title");
    switch (type) {
      case TYPE.createThere: return { type: "create", title, place: place.id, items: elements() };
      case TYPE.create: return { type: "create", title, items: elements() };
      case TYPE.scoreThere: return { type: "score", title, place: place.id, ratio: SCORE_RATIOS[difficulty] };
      case TYPE.score: return { type: "score", title, ratio: SCORE_RATIOS[difficulty] };
      case TYPE.chain: return { type: "chain", title, place: place.id, index: 8 + difficulty };
      case TYPE.lentRecipe: return { type: "cauldron", title, recipe: recipe.id, times: 1, lent: true, collect: true };
      case TYPE.transmute: {
        const { result } = recipeById.get(recipe.id)!;
        if (result.type !== "add") throw new Error("unexpected result");
        return { type: "transmute", title, items: { [result.item]: result.quantity * (1 + difficulty) } };
      }
      default: return { type: "cauldron", title, recipe: recipe.id, times };
    }
  };
  const factor = REWARD_FACTORS[difficulty];
  return {
    name: quest.named ? quest.name : tell("name"),
    begin: { text: tell("begin") },
    end: { text: tell("end") },
    goals: [goal()],
    rewards: [
      ...quest.rewards,
      { type: "reputation", school: quest.school ?? "gu", amount: Math.round(BASE.reputation * factor) },
      { type: "gold", amount: Math.round(BASE.gold * factor) },
      { type: "xp", amount: Math.round(BASE.xp * factor) },
    ],
  };
}
