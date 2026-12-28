import { periodOf } from "../seasonDates.ts";
import { ofSchool, SCHOOLS, type School } from "../schoolNames.ts";
import { categoryName } from "./ranks.ts";
import { rankName, reputationRank, type Reputations } from "./schools.ts";
import { readData } from "./items.ts";
import type { Quantities } from "../quantities.ts";

/**
 * Conditions écrites dans les données d'origine, par exemple « (sch(ap)+reput(ap,1))|reput(ap,2) » :
 * « + » veut dire et, « | » veut dire ou, « ! » veut dire non. Comme dans Script.hx,
 * ces signes n'ont pas de priorité : le reste de l'expression forme toujours le second membre.
 */
export type Condition =
  | { test: string; args: string[] }
  | { not: Condition }
  | { all: [Condition, Condition] }
  | { any: [Condition, Condition] };

/** Première quête du prologue : créer un Foloeil devant Altus. */
export const FIRST_QUEST = "first";

export function parseCondition(source: string): Condition {
  let at = 0;
  const fail = (): never => {
    throw new Error(`condition invalide au caractère ${at} : ${source}`);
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

/** Ce que les conditions regardent chez un joueur. */
export type Facts = {
  username: string;
  school: School;
  grade: number;
  gold: number;
  tokens: number;
  reputations: Reputations;
  /** Collections, téléporteurs et souvenirs laissés par les dialogues. */
  belongings: Set<string>;
  ranks: Map<string, number>;
  items: Quantities;
  /** Quêtes terminées au moins une fois. */
  quests: Set<string>;
  /** Quête suivie, numéro de son étape et objets mis de côté pour elle. */
  quest: { id: string; step: number; bag: Quantities } | null;
  /** Personnage du portrait, changé par certaines recettes. */
  family: number;
  season: string | null;
  /** Jour de la semaine à Paris, de 0 pour dimanche à 6. */
  weekday: number;
  /** Le Poum Noël n'a pas encore photographié cette apparence. */
  photo: boolean;
};

const isReputed = (f: Facts, school: string, rank: string) => reputationRank(f.reputations[school as School]) >= Number(rank);
/** « Elt(9):12 » ou « Elt(9) » et « 12 » : l'archive écrit les deux. */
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
  // Seul le personnage (partie 0) est testé dans les données.
  hasavatar: (f, part, value) => part === "0" && f.family === Number(value),
  worldmod: (f, season) => f.season === season,
  weekday: (f, day) => f.weekday === Number(day),
  numname: (f) => /\d$/.test(f.username),
  xmasface: (f) => f.photo,
  // Lieux jamais ouverts et version d'essai.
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

const collectionNames = new Map(readData<{ id: string; name: string }[]>("collections").map((c) => [c.id, c.name]));
const questNames = new Map(readData<{ id: string; name: string }[]>("quests").map((q) => [q.id, q.name]));
const questName = (id: string) => questNames.get(id) || "Une quête de l'école";

/** Dit en français ce qui manque au joueur, ou null si la condition n'a rien d'utile à lui apprendre. */
export function explain(condition: Condition | null, facts: Facts): string | null {
  if (!condition || "not" in condition) return null;
  if ("all" in condition) return condition.all.map((c) => (isTrue(c, facts) ? null : explain(c, facts))).filter(Boolean).join(" et ") || null;
  if ("any" in condition) {
    // Une partie de la règle vise les élèves d'une école, l'autre les visiteurs : n'afficher que celle du joueur.
    const [own, others] = condition.any;
    const school = "test" in own && ["sch", "fsch", "grade"].includes(own.test) ? own.args[0] : null;
    if (school) return explain(facts.school === school ? own : others, facts) ?? explain(own, facts);
    return condition.any.map((c) => explain(c, facts)).filter(Boolean).join(" ou ") || null;
  }
  const { test, args } = condition;
  const name = SCHOOLS[args[0] as School];
  switch (test) {
    case "sch": return `être élève de l'école ${name}`;
    case "grade": return args[0] ? `être élève de l'école ${name} et niveau ${args[1]}` : `être niveau ${args[1]}`;
    case "reput": return `réputation « ${rankName(Number(args[1]))} » auprès ${ofSchool(args[0] as School)}`;
    case "fsch": return `être élève de l'école ${name}, niveau ${args[1]}, avec la réputation « ${rankName(Number(args[2]))} »`;
    case "quest": return `avoir terminé la quête « ${questName(args[0])} »`;
    case "rank": return `rang ${args[1]} en catégorie ${categoryName(args[0])}`;
    case "hascollection": return `posséder : ${collectionNames.get(args[0]) ?? args[0]}`;
    case "worldmod": return args[0] === "xmas" ? `attendre Noël, ${periodOf("xmas")}` : `attendre la fête d'Halloween, ${periodOf("halow")}`;
    default: return null;
  }
}
