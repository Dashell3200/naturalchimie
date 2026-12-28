/**
 * Quêtes quotidiennes des écoles. Leurs textes, leurs huit types et leurs gains de base viennent de l'archive ;
 * le tirage lui-même était dans le code perdu du serveur et a été réécrit.
 */
import { createHash } from "node:crypto";
import { createRng } from "../engine/rng.ts";
import { SCHOOLS } from "../schoolNames.ts";
import type { Facts } from "./conditions.ts";
import { readData } from "./items.ts";
import { closedReason, openPlaces } from "./places.ts";
import type { Quest, QuestGoal, QuestStory } from "./questSteps.ts";
import { isForbidden, recipeById, recipes } from "./recipes.ts";
import { OPPONENTS } from "./schools.ts";
import type { Quantities } from "../quantities.ts";

type Texts = { name: string; begin: string; title: string; end: string };
const texts = readData<Texts[][]>("dailyTexts");

// Data.hx : gains d'une quête tirée au sort, avant l'effet de la difficulté.
const BASE = { xp: 12, gold: 80, reputation: 6 };
const REWARD_FACTORS = [1, 1.5, 2];
const SCORE_RATIOS = [1.2, 1.5, 1.8];
/** Quantités demandées, du plus courant au plus rare des éléments d'un lieu. */
const ELEMENTS: { common: [number, number]; rare: number; rareCount: number }[] = [
  { common: [5, 4], rare: 0, rareCount: 0 },
  { common: [6, 4], rare: 1, rareCount: 2 },
  { common: [7, 4], rare: 2, rareCount: 3 },
];
const POSITIONS = ["9e", "10e", "11e"];
/** Types de l'archive. */
const TYPE = { createThere: 0, create: 1, scoreThere: 2, score: 3, chain: 4, lentRecipe: 5, transmute: 6, repeatRecipe: 7 };
/** La quête de Vorace demande toujours un score à battre dans un lieu précis. */
const ALWAYS_SCORE = "vora";

const difficultyOf = (quest: Quest) => (quest.id === ALWAYS_SCORE ? 2 : "abc".indexOf(quest.id.at(-1)!));

/** La même quête toute la journée pour un joueur donné : la refuser ne permet pas d'en tirer une autre. */
export function drawDailyQuest(quest: Quest, userId: number, day: string, facts: Facts, known: Set<string>): QuestStory {
  const rng = createRng(createHash("sha256").update(`${userId} ${quest.id} ${day}`).digest("hex").slice(0, 32));
  const pick = <T>(list: T[]) => list[rng.next(list.length)];
  const difficulty = difficultyOf(quest);

  const place = pick(openPlaces.filter((p) => p.game.mode === "dft" && !closedReason(p, facts)));
  const allowed = recipes.filter((r) => !r.questOnly && !r.flash && !isForbidden(r, facts.school) && r.needs.every((n) => n.item.startsWith("Elt(")));
  const lent = allowed.filter((r) => r.sources.some((s) => s.way === "random" && s.weight >= [200, 100, 1][difficulty]));
  const mine = allowed.filter((r) => known.has(r.id));
  const products = mine.filter((r) => r.result.type === "add" && !r.result.item.includes("null"));

  const types = Object.values(TYPE).filter((t) => {
    if (quest.id === ALWAYS_SCORE) return t === TYPE.scoreThere;
    if (t === TYPE.transmute) return products.length > 0;
    return t !== TYPE.repeatRecipe || mine.length > 0;
  });
  const type = pick(types);
  const text = pick(texts[type]);

  const elements = (): Quantities => {
    const { common, rare, rareCount } = ELEMENTS[difficulty];
    const wanted: Quantities = { [`Elt(${4 + rng.next(3)})`]: common[0] + rng.next(4), "Elt(7)": common[1] + rng.next(3) };
    if (rareCount) wanted[type === TYPE.createThere ? `Elt(${place.game.chain[rng.next(rare)]})` : `Elt(${pick([12, 16, 20, 24])})`] = rareCount;
    return wanted;
  };
  const recipe = pick(type === TYPE.lentRecipe ? lent : type === TYPE.transmute ? products : mine.length ? mine : lent);
  const times = 2 + difficulty;
  const words: Record<string, string> = {
    zone: place.name,
    pos: POSITIONS[difficulty],
    recipe: `« ${recipe.name} »`,
    x: String(times),
    sch: facts.school === "gu" ? "notre école" : SCHOOLS[facts.school],
    opp: SCHOOLS[OPPONENTS[facts.school] ?? "ap"],
  };
  const fill = (source: string) => source.replace(/::(\w+)::/g, (_, word) => words[word]).replace(/\s*:$/, ".").replace(/ \)/g, ")").trim();

  const goal = (): QuestGoal => {
    const title = fill(text.title);
    switch (type) {
      case TYPE.createThere: return { type: "create", title, place: place.id, items: elements() };
      case TYPE.create: return { type: "create", title, items: elements() };
      case TYPE.scoreThere: return { type: "score", title, place: place.id, ratio: SCORE_RATIOS[difficulty] };
      case TYPE.score: return { type: "score", title, ratio: SCORE_RATIOS[difficulty] };
      case TYPE.chain: return { type: "chain", title, place: place.id, index: 8 + difficulty };
      case TYPE.lentRecipe: return { type: "cauldron", title, recipe: recipe.id, times: 1, lent: true, collect: true };
      case TYPE.transmute: {
        const { result } = recipeById.get(recipe.id)!;
        if (result.type !== "add") throw new Error("résultat inattendu");
        return { type: "transmute", title, items: { [result.item]: result.quantity * (1 + difficulty) } };
      }
      default: return { type: "cauldron", title, recipe: recipe.id, times };
    }
  };
  const factor = REWARD_FACTORS[difficulty];
  return {
    name: quest.name || text.name,
    begin: { text: fill(text.begin) },
    end: { text: fill(text.end) },
    goals: [goal()],
    rewards: [
      ...quest.rewards,
      { type: "reputation", school: quest.school ?? "gu", amount: Math.round(BASE.reputation * factor) },
      { type: "gold", amount: Math.round(BASE.gold * factor) },
      { type: "xp", amount: Math.round(BASE.xp * factor) },
    ],
  };
}
