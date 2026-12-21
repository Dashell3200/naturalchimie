import type { Tx } from "./db.ts";
import { ofSchool } from "../schoolNames.ts";
import { categoryName, rankOf } from "./ranks.ts";
import { rankName, readReputations, reputationRank, SCHOOLS, type Reputations, type School } from "./schools.ts";
import type { Player } from "./wallet.ts";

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
  school: School;
  grade: number;
  reputations: Reputations;
  belongings: Set<string>;
  ranks: Map<string, number>;
};

/**
 * Les quêtes arrivent dans la prochaine étape. D'ici là, le prologue compte comme terminé,
 * sans quoi le royaume resterait fermé, et les autres quêtes comme jamais commencées.
 */
const PROLOGUE = new Set(["first", "bours", "grim", "siflex"]);
const WHISTLE = "siflex";

const isReputed = (f: Facts, school: string, rank: string) => reputationRank(f.reputations[school as School]) >= Number(rank);
const TESTS: Record<string, (facts: Facts, ...args: string[]) => boolean> = {
  disable: () => false,
  sch: (f, school) => f.school === school,
  grade: (f, school, grade) => (school === "" || f.school === school) && f.grade >= Number(grade),
  reput: isReputed,
  fsch: (f, school, grade, rank) => f.school === school && f.grade >= Number(grade) && isReputed(f, school, rank),
  rank: (f, category, rank) => (f.ranks.get(category) ?? 0) >= Number(rank),
  quest: (_, quest) => PROLOGUE.has(quest),
  curquest: () => false,
  hascollection: (f, item) => item === WHISTLE || f.belongings.has(item),
  fx: (f, effect) => f.belongings.has(effect),
  // Fêtes du calendrier : étape 4.
  worldmod: () => false,
  hasavatar: () => false,
};

export function isTrue(condition: Condition | null, facts: Facts): boolean {
  if (!condition) return true;
  if ("not" in condition) return !isTrue(condition.not, facts);
  if ("all" in condition) return condition.all.every((c) => isTrue(c, facts));
  if ("any" in condition) return condition.any.some((c) => isTrue(c, facts));
  return TESTS[condition.test](facts, ...condition.args);
}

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
    case "rank": return `rang ${args[1]} en catégorie ${categoryName(args[0])}`;
    default: return null;
  }
}

export async function readFacts(tx: Tx, player: Player): Promise<Facts> {
  const id = [player.user_id];
  const belongings = await tx.query<{ item: string }>("SELECT item FROM belongings WHERE user_id = $1", id);
  const ranks = await tx.query<{ category: string; points: number }>("SELECT category, points FROM recipe_ranks WHERE user_id = $1", id);
  return {
    school: player.school,
    grade: player.grade,
    reputations: await readReputations(tx, player.user_id),
    belongings: new Set(belongings.rows.map((r) => r.item)),
    ranks: new Map(ranks.rows.map((r) => [r.category, rankOf(r.points).level])),
  };
}
