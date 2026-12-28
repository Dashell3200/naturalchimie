/** Rules of the class race, without a database: objectives, knowledge, exchanges and reward tiers. */
import { knowledgeName } from "@naturalchimie/common/names.ts";
import { say, type Text } from "@naturalchimie/common/text.ts";
import type { School } from "@naturalchimie/common/schools.ts";
import { STEPS_BY_SCHOOL_RANK } from "@naturalchimie/common/classRules.ts";
import { itemInfo, readSharedData, elementOf } from "../world/items.ts";
import type { Quantities } from "@naturalchimie/common/quantities.ts";

export type Need = { item: string; quantity: number; given: number };
type Knowledge = {
  id: string;
  place: [number, number];
  max: number;
  school: School | null;
  after: string[];
  values: number[] | null;
  perMember: boolean;
};
type Base = { amount: number; all: boolean; perMember: boolean };
export type WheelReward = {
  id: string;
  line: number;
  step: number;
  reward: Base &
    (
      | { type: "token" | "otherrecipe" }
      | { type: "reput"; own: boolean }
      | { type: "item"; item: string }
      | { type: "randomrecipe"; minWeight: number; maxWeight: number }
      | { type: "secretrecipe"; kind: "obj" | "avatar" }
    );
};
/** Draws an integer between 0 and n, excluded. */
type Random = (n: number) => number;

const data = readSharedData<{ needs: Record<string, Partial<Record<School, number>>>; knowledges: Knowledge[]; wheels: WheelReward[] }>("race");
export const knowledges = data.knowledges;
export const wheelRewards = data.wheels;
export const knowledgeById = new Map(knowledges.map((k) => [k.id, k]));

// --- Ingredients ---

const POTIONS = 12;
/** Rank of an element, from 0 (green potion) to 11 (gold nugget, magma…), or null for an item. */
export const rankOfElement = (item: string): number | null => {
  const id = elementOf(item);
  return id === null ? null : id < POTIONS ? id : 8 + ((id - POTIONS) % 4);
};
const pointsOf = (item: string, school: School) => data.needs[item]?.[school] ?? null;
const remaining = (n: Need) => Math.max(0, n.quantity - n.given);
export const isComplete = (needs: Need[]) => needs.every((n) => remaining(n) === 0);

// --- Knowledge ---

/** Points placed in each knowledge, and knowledge obtained by spying. */
export type Learned = { points: Record<string, number>; spied: string | null };
const levelOf = ({ points, spied }: Learned, id: string) => points[id] ?? (spied === id ? 1 : 0);
/** Value of a knowledge: 0 if it is not learned, 1 if it is and has no value. */
export function powerOf(learned: Learned, id: string, members = 1): number {
  const level = levelOf(learned, id);
  const { values, perMember } = knowledgeById.get(id)!;
  return level === 0 ? 0 : values ? values[Math.min(level, values.length) - 1] * (perMember ? members : 1) : 1;
}
export function describeKnowledge(k: Knowledge, level: number, members: number): Text {
  const i = Math.max(0, Math.min(level, k.max) - 1);
  return say(`race.knowledge.${k.id}`, k.values ? { x: k.values[i] * (k.perMember ? members : 1), level: i + 1 } : undefined);
}
export const rewardSummary = (id: string) => say(`race.wheel.${id}`);

/** One more row of the tree for every four points obtained. */
const POINTS_PER_LINE = 4;
export const treeOf = (school: School) => knowledges.filter((k) => !k.school || k.school === school);

/** Why this knowledge cannot receive one more point, or null. */
export function knowledgeBlocker(k: Knowledge, learned: Learned, earned: number): Text | null {
  if ((learned.points[k.id] ?? 0) >= k.max) return say("errors.knowledgeFull");
  if (earned < k.place[1] * POINTS_PER_LINE) return say("errors.knowledgeLine", { n: k.place[1] * POINTS_PER_LINE });
  const before = k.after.map((id) => knowledgeById.get(id)!);
  if (before.length > 0 && !before.some((b) => (learned.points[b.id] ?? 0) >= b.max)) {
    return say("errors.knowledgeAfter", { knowledges: { sayAny: before.map((b) => say("errors.quoted", { name: knowledgeName(b.id) })) } });
  }
  return null;
}

/** Exclusive knowledge of another school, at random. */
export function spyOn(school: School, random: Random): string {
  const others = knowledges.filter((k) => k.school && k.school !== school);
  return others[random(others.length)].id;
}

// --- Objectives ---

// The original code is missing. These numbers follow the history of a real class of five members:
// ten ingredients of 8 points at objective 1, thirteen of about 14 points at 36.
const FIRST_POINTS = 16;
const POINTS_PER_LEVEL = 0.75;
const FIRST_KINDS = 10;
const LEVELS_PER_KIND = 12;
const MAX_KINDS = 14;
/** A rare ingredient only appears when it fits comfortably within the share of a class of five. */
const RARE_SHARE = 0.6;
const OBJECT_SHARE = 1;
const OBJECT_CHANCE = 35;
const USUAL_MEMBERS = 5;

type ObjectiveOptions = { level: number; members: number; school: School; learned: Learned };
export function drawObjective({ level, members, school, learned }: ObjectiveOptions, random: Random): { needs: Need[]; procs: string[] } {
  const perMember = FIRST_POINTS + (level - 1) * POINTS_PER_LEVEL;
  const kinds = Math.min(MAX_KINDS, FIRST_KINDS + Math.floor((level - 1) / LEVELS_PER_KIND));
  const usual = (perMember * USUAL_MEMBERS) / kinds;
  const share = ((perMember * members) / kinds) * (1 - powerOf(learned, "thumb") / 100);
  const quantity = (points: number) => Math.max(1, Math.round((share / points) * (0.9 + random(21) / 100)));
  const candidates = Object.keys(data.needs).flatMap((item) => {
    const points = pointsOf(item, school);
    return points ? [{ item, points, element: elementOf(item) !== null }] : [];
  });
  const draw = <T>(pool: T[]) => pool.splice(random(pool.length), 1)[0];

  const elements = candidates.filter((c) => c.element && c.points <= usual * RARE_SHARE);
  const objects = candidates.filter((c) => !c.element && itemInfo(c.item)?.playable && c.points <= usual * OBJECT_SHARE);
  const chosen = objects.length > 0 && random(100) < OBJECT_CHANCE ? [draw(objects)] : [];
  while (chosen.length < kinds && elements.length > 0) chosen.push(draw(elements));
  const needs: Need[] = chosen.map((c) => ({ item: c.item, quantity: quantity(c.points), given: 0 }));
  const procs: string[] = powerOf(learned, "thumb") ? ["thumb"] : [];
  const add = (item: string, n: number) => {
    const same = needs.find((need) => need.item === item);
    if (same) same.quantity += n;
    else needs.push({ item, quantity: n, given: 0 });
  };

  // « Trop facile ! » replaces the potions, « Déflation élémentaire » the rarest element.
  const easy = powerOf(learned, "easy");
  for (const need of [...needs]) {
    const id = elementOf(need.item);
    if (id === null || id > 3 || random(100) >= easy) continue;
    needs.splice(needs.indexOf(need), 1);
    add(`Elt(${4 + random(5)})`, need.quantity);
    if (!procs.includes("easy")) procs.push("easy");
  }
  if (random(100) < powerOf(learned, "crash")) {
    const best = Math.max(...needs.map((n) => rankOfElement(n.item) ?? -1));
    const top = needs.filter((n) => rankOfElement(n.item) === best);
    const target = top[random(top.length)];
    const points = pointsOf(target.item, school)!;
    const lower = Math.max(...candidates.filter((c) => c.element && c.points < points).map((c) => c.points));
    if (Number.isFinite(lower)) {
      const replacements = candidates.filter((c) => c.element && c.points === lower);
      needs.splice(needs.indexOf(target), 1);
      add(replacements[random(replacements.length)].item, quantity(lower));
      procs.push("crash");
    }
  }
  return { needs, procs };
}

// --- Donations to the well ---

const FIRE_TO_WATER = 4;
const FIRST_FIRE = 16;

/** What each knowledge accepts in place of a requested ingredient, in the original order. */
type Swap = { id: string; accepts: (item: string) => boolean; count: number; ranks?: (rank: number) => boolean; into?: (item: string) => string };
function swaps(learned: Learned): Swap[] {
  const value = (id: string) => powerOf(learned, id);
  const all: Swap[] = [
    { id: "vigor", accepts: (i) => i === "Pa", count: 2, ranks: (r) => r < 8 },
    { id: "press", accepts: (i) => i === "QuestObj(geminishregular)", count: 1, ranks: (r) => r === 9 },
    { id: "catz", accepts: (i) => i === "Catz", count: 1, ranks: (r) => r === value("catz") - 1 },
    { id: "shine", accepts: (i) => i === "Elt(11)", count: 1, ranks: (r) => r === 11 },
    {
      id: "hot", count: 1, into: (i) => `Elt(${elementOf(i)! - FIRE_TO_WATER})`,
      accepts: (i) => (elementOf(i) ?? 0) >= FIRST_FIRE && elementOf(i)! < FIRST_FIRE + value("hot") - 8,
    },
    { id: "hungry", accepts: (i) => i === "QuestObj(chocapic)", count: value("hungry"), ranks: (r) => r === 10 || r === 11 },
  ];
  return all.filter((s) => value(s.id) > 0);
}
const RANDOM = "random";
const PAYMENT = "bakch";
/** Magic items with no known price, and the share of their value returned in elements, according to Knowledge.hx. */
const UNKNOWN_OBJECT_POINTS = 8;
const objectPoints = (item: string, school: School, random: Random) => {
  const points = pointsOf(item, school) ?? UNKNOWN_OBJECT_POINTS;
  const luck = random(100);
  const factor = luck === 0 ? 2.2 : luck < 6 ? 1.8 : luck < 16 ? 1.1 : luck < 80 ? 1 : 0.85;
  return Math.max(1, Math.round(0.75 * Math.round(points * factor)));
};

/** True if the class can exchange this item for a still requested ingredient. */
export function isAccepted(item: string, needs: Need[], learned: Learned): boolean {
  const open = needs.filter((n) => remaining(n) > 0);
  if (open.some((n) => n.item === item)) return true;
  const elements = open.filter((n) => rankOfElement(n.item) !== null);
  if (powerOf(learned, RANDOM) && itemInfo(item)?.playable) return elements.length > 0;
  return swaps(learned).some((s) => s.accepts(item) && elements.some((n) => (s.into ? n.item === s.into(item) : s.ranks!(rankOfElement(n.item)!))));
}
/** True if kubors can still replace an element. */
export const acceptsPayment = (needs: Need[], learned: Learned) =>
  powerOf(learned, PAYMENT) > 0 && needs.some((n) => remaining(n) > 0 && rankOfElement(n.item) !== null);

type Contribution = { needs: Need[]; used: Quantities; payments: number; given: Quantities; powers: string[] };

/** Fills the objective with a player's offer. What is of no use is not taken. */
export function contribute(needs: Need[], offer: Quantities, payments: number, school: School, learned: Learned, random: Random): Contribution {
  const next = needs.map((n) => ({ ...n }));
  const left = { ...offer };
  const result: Contribution = { needs: next, used: {}, payments: 0, given: {}, powers: [] };
  const fill = (need: Need, n: number) => {
    need.given += n;
    result.given[need.item] = (result.given[need.item] ?? 0) + n;
  };
  const take = (item: string, n: number) => {
    left[item] -= n;
    result.used[item] = (result.used[item] ?? 0) + n;
  };
  const elements = (accept: (rank: number, item: string) => boolean) =>
    next.filter((n) => remaining(n) > 0 && rankOfElement(n.item) !== null && accept(rankOfElement(n.item)!, n.item));
  const usePower = (id: string) => {
    if (!result.powers.includes(id)) result.powers.push(id);
  };

  for (const need of next) {
    const n = Math.min(remaining(need), left[need.item] ?? 0);
    if (n <= 0) continue;
    take(need.item, n);
    fill(need, n);
  }
  if (powerOf(learned, PAYMENT)) {
    for (; result.payments < payments; result.payments++) {
      const open = elements(() => true);
      if (!open.length) break;
      const best = Math.max(...open.map((n) => rankOfElement(n.item)!));
      const top = open.filter((n) => rankOfElement(n.item) === best);
      fill(top[random(top.length)], 1);
      usePower(PAYMENT);
    }
  }
  for (const swap of swaps(learned)) {
    for (const item of Object.keys(left).filter(swap.accepts)) {
      while (left[item] > 0) {
        const matches = () => elements((rank, id) => (swap.into ? id === swap.into(item) : swap.ranks!(rank)));
        if (!matches().length) break;
        take(item, 1);
        for (let i = 0; i < swap.count; i++) {
          const open = matches();
          if (open.length) fill(open[random(open.length)], 1);
        }
        usePower(swap.id);
      }
    }
  }
  if (powerOf(learned, RANDOM)) {
    for (const item of Object.keys(left).filter((i) => itemInfo(i)?.playable)) {
      while (left[item] > 0 && elements(() => true).length) {
        take(item, 1);
        usePower(RANDOM);
        for (let points = objectPoints(item, school, random); points > 0; ) {
          const open = elements(() => true);
          if (!open.length) break;
          const need = open[random(open.length)];
          fill(need, 1);
          points -= pointsOf(need.item, school)!;
        }
      }
    }
  }
  return result;
}

// --- End of the race ---

/** Cogwheels given to the first ten classes, and grade points. */
export const EXTRA_WHEELS = [5, 5, 3, 2, 2, 1, 1, 1, 1, 1];
export const gradeWon = (rank: number) => Math.max(0, 11 - rank);
/** Each objective earns the school five points per member. */
export const SCHOOL_POINTS_PER_MEMBER = 5;
export const JOKER_COST_PER_MEMBER = 2500;

/** Cogwheels that can be placed on a row, depending on the school's rank: 2 for the fourth, 14 for the first. */
export const maxSteps = (schoolRank: number) => STEPS_BY_SCHOOL_RANK[schoolRank - 1];
export const LINES = 3;
/** Rewards reached with this number of cogwheels on each row. */
export const reachedRewards = (lines: number[]) => wheelRewards.filter((r) => r.step < lines[r.line]);
