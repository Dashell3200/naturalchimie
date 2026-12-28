import { belongingName, categoryName, ofSchool, questName, reputationName, schoolName } from "@naturalchimie/common/names.ts";
import { say, type Text } from "@naturalchimie/common/text.ts";
import { SEASON_DATES } from "@naturalchimie/common/seasonDates.ts";
import type { School } from "@naturalchimie/common/schools.ts";
import { reputationRank, type Reputations } from "./schools.ts";
import { readData } from "./items.ts";
import type { Quantities } from "@naturalchimie/common/quantities.ts";

/**
 * Conditions written in the original data, for example « (sch(ap)+reput(ap,1))|reput(ap,2) »:
 * « + » means and, « | » means or, « ! » means not. As in Script.hx,
 * these signs have no precedence: the rest of the expression always forms the second operand.
 */
export type Condition =
  | { test: string; args: string[] }
  | { not: Condition }
  | { all: [Condition, Condition] }
  | { any: [Condition, Condition] };

/** First quest of the prologue: create a Foloeil in front of Altus. */
export const FIRST_QUEST = "first";

export function parseCondition(source: string): Condition {
  let at = 0;
  const fail = (): never => {
    throw new Error(`invalid condition at character ${at}: ${source}`);
  };
  const single = (): Condition => {
    if (source[at] === "!") {
      at++;
      return { not: single() };
    }
    if (source[at] === "(") {
      at++;
      const inner = expression();
      if (source[at++] !== ")") fail();
      return inner;
    }
    const [call, test, args] = /^([a-z]+)\(((?:[^()]|\([^()]*\))*)\)/.exec(source.slice(at)) ?? fail();
    if (!TESTS[test]) fail();
    at += call.length;
    return { test, args: args ? args.split(",") : [] };
  };
  const expression = (): Condition => {
    const first = single();
    const sign = source[at];
    if (sign !== "+" && sign !== "|") return first;
    at++;
    const pair: [Condition, Condition] = [first, expression()];
    return sign === "+" ? { all: pair } : { any: pair };
  };
  const result = expression();
  return at === source.length ? result : fail();
}

/** What the conditions look at in a player. */
export type Facts = {
  username: string;
  school: School;
  grade: number;
  gold: number;
  tokens: number;
  reputations: Reputations;
  /** Collections, teleporters and mementos left by dialogues. */
  belongings: Set<string>;
  ranks: Map<string, number>;
  items: Quantities;
  /** Quests completed at least once. */
  quests: Set<string>;
  /** Followed quest, number of its step and items set aside for it. */
  quest: { id: string; step: number; bag: Quantities } | null;
  /** Portrait character, changed by some recipes. */
  family: number;
  season: string | null;
  /** Day of the week in Paris, from 0 for Sunday to 6. */
  weekday: number;
  /** The Poum Noël has not yet photographed this appearance. */
  photo: boolean;
};

const isReputed = (f: Facts, school: string, rank: string) => reputationRank(f.reputations[school as School]) >= Number(rank);
/** « Elt(9):12 » or « Elt(9) » and « 12 »: the archive writes both. */
function owns(items: Quantities, source: string, quantity?: string) {
  const [, id, inline] = /^(.*?)(?::(\d+))?$/.exec(source)!;
  return (items[id] ?? 0) >= Number(quantity ?? inline ?? 1);
}
const never = () => false;
const TESTS: Record<string, (facts: Facts, ...args: string[]) => boolean> = {
  sch: (f, school) => f.school === school,
  grade: (f, school, grade) => (school === "" || f.school === school) && f.grade >= Number(grade),
  reput: isReputed,
  fsch: (f, school, grade, rank) => f.school === school && f.grade >= Number(grade) && isReputed(f, school, rank),
  rank: (f, category, rank) => (f.ranks.get(category) ?? 0) >= Number(rank),
  quest: (f, quest) => f.quests.has(quest),
  curquest: (f, quest, step) => f.quest?.id === quest && (step === undefined || f.quest.step === Number(step)),
  firstplaydone: (f) => f.quests.has(FIRST_QUEST),
  hascollection: (f, item) => f.belongings.has(item),
  fx: (f, effect) => f.belongings.has(effect),
  hasobject: (f, item, quantity) => owns(f.items, item, quantity),
  hasqobject: (f, item, quantity) => owns(f.quest?.bag ?? {}, item, quantity),
  hasgold: (f, gold) => f.gold >= Number(gold),
  hastoken: (f, tokens) => f.tokens >= Number(tokens),
  // Only the character (part 0) is tested in the data.
  hasavatar: (f, part, value) => part === "0" && f.family === Number(value),
  worldmod: (f, season) => f.season === season,
  weekday: (f, day) => f.weekday === Number(day),
  numname: (f) => /\d$/.test(f.username),
  xmasface: (f) => f.photo,
  // Places never opened and trial version.
  disable: never,
  demo: never,
  beta: never,
};

export function isTrue(condition: Condition | null, facts: Facts): boolean {
  if (!condition) return true;
  if ("not" in condition) return !isTrue(condition.not, facts);
  if ("all" in condition) return condition.all.every((c) => isTrue(c, facts));
  if ("any" in condition) return condition.any.some((c) => isTrue(c, facts));
  return TESTS[condition.test](facts, ...condition.args);
}

const unnamed = new Set(readData<{ id: string; generated: boolean; named?: boolean }[]>("quests").filter((q) => q.generated && !q.named).map((q) => q.id));
/** Most quests drawn at random are only named once drawn. */
export const nameOfQuest = (id: string) => (unnamed.has(id) ? say("names.schoolQuest") : questName(id));

const isKnown = (text: Text | null) => text !== null;
/** One sentence out of several, or null without any. */
const gathered = (texts: (Text | null)[], join: (texts: Text[]) => Text): Text | null => {
  const known = texts.filter(isKnown);
  return known.length > 1 ? join(known) : known[0] ?? null;
};
const during = (key: string, { from, to }: { from: string; to: string }) => say(key, { from: { sayYearly: from }, to: { sayYearly: to } });

/** Says what the player lacks, or null if the condition has nothing useful to teach them. */
export function explain(condition: Condition | null, facts: Facts): Text | null {
  if (!condition || "not" in condition) return null;
  if ("all" in condition) return gathered(condition.all.map((c) => (isTrue(c, facts) ? null : explain(c, facts))), (sayAll) => ({ sayAll }));
  if ("any" in condition) {
    // Part of the rule targets the pupils of a school, the other the visitors: show only the player's.
    const [own, others] = condition.any;
    const school = "test" in own && ["sch", "fsch", "grade"].includes(own.test) ? own.args[0] : null;
    if (school) return explain(facts.school === school ? own : others, facts) ?? explain(own, facts);
    return gathered(condition.any.map((c) => explain(c, facts)), (sayAny) => ({ sayAny }));
  }
  const { test, args } = condition;
  const school = args[0] as School;
  switch (test) {
    case "sch": return say("errors.ifSchool", { school: schoolName(school) });
    case "grade": return args[0] ? say("errors.ifSchoolGrade", { school: schoolName(school), grade: args[1] }) : say("errors.ifGrade", { grade: args[1] });
    case "reput": return say("errors.ifReputation", { rank: reputationName(args[1]), school: ofSchool(school) });
    case "fsch": return say("errors.ifSchoolGradeReputation", { school: schoolName(school), grade: args[1], rank: reputationName(args[2]) });
    case "quest": return say("errors.ifQuest", { quest: nameOfQuest(args[0]) });
    case "rank": return say("errors.ifRank", { rank: args[1], category: categoryName(args[0]) });
    case "hascollection": return say("errors.ifOwned", { item: belongingName(args[0]) });
    case "worldmod": return args[0] === "xmas" ? during("errors.ifChristmas", SEASON_DATES.xmas) : during("errors.ifHalloween", SEASON_DATES.halow);
    default: return null;
  }
}
