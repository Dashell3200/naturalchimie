/** Règles de la lutte des classes, sans base de données : objectifs, savoirs, échanges et paliers de récompenses. */
import { itemInfo, readData } from "./items.ts";
import type { School } from "./schools.ts";
import type { Quantities } from "./wallet.ts";

export type Need = { item: string; quantity: number; given: number };
export type Knowledge = {
  id: string;
  name: string;
  description: string;
  place: [number, number];
  max: number;
  school: School | null;
  after: string[];
  values: number[] | null;
  perMember: boolean;
  words: string[] | null;
};
type Base = { amount: number; all: boolean; perMember: boolean };
export type WheelReward = {
  id: string;
  name: string;
  summary: string;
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
/** Tire un entier entre 0 et n exclu. */
export type Random = (n: number) => number;

const data = readData<{ needs: Record<string, Partial<Record<School, number>>>; knowledges: Knowledge[]; wheels: WheelReward[] }>("race");
export const knowledges = data.knowledges;
export const wheelRewards = data.wheels;
export const knowledgeById = new Map(knowledges.map((k) => [k.id, k]));

// --- Ingrédients ---

const POTIONS = 12;
const elementOf = (item: string) => {
  const id = /^Elt\((\d+)\)$/.exec(item)?.[1];
  return id === undefined ? null : Number(id);
};
/** Rang d'un élément, de 0 (potion verte) à 11 (pépite d'or, magma…), ou null pour un objet. */
export const rankOfElement = (item: string): number | null => {
  const id = elementOf(item);
  return id === null ? null : id < POTIONS ? id : 8 + ((id - POTIONS) % 4);
};
const pointsOf = (item: string, school: School) => data.needs[item]?.[school] ?? null;
const remaining = (n: Need) => Math.max(0, n.quantity - n.given);
export const isComplete = (needs: Need[]) => needs.every((n) => remaining(n) === 0);

// --- Savoirs ---

/** Points placés dans chaque savoir, et savoir obtenu par espionnage. */
export type Learned = { points: Record<string, number>; spied: string | null };
export const levelOf = ({ points, spied }: Learned, id: string) => points[id] ?? (spied === id ? 1 : 0);
/** Valeur d'un savoir : 0 s'il n'est pas appris, 1 s'il l'est et n'a pas de valeur. */
export function powerOf(learned: Learned, id: string, members = 1): number {
  const level = levelOf(learned, id);
  const { values, perMember } = knowledgeById.get(id)!;
  return level === 0 ? 0 : values ? values[Math.min(level, values.length) - 1] * (perMember ? members : 1) : 1;
}
export function describeKnowledge(k: Knowledge, level: number, members: number): string {
  const i = Math.max(0, Math.min(level, k.max) - 1);
  const value = k.values ? k.values[i] * (k.perMember ? members : 1) : "";
  return k.description.replace("::X::", value.toLocaleString("fr-FR")).replace("::COMP::", k.words?.[i] ?? "");
}

/** Une ligne de plus de l'arbre tous les quatre points obtenus. */
export const POINTS_PER_LINE = 4;
/** L'aurificateur n'existe pas encore : son amélioration non plus. */
const LATER = "score";
export const treeOf = (school: School) => knowledges.filter((k) => !k.school || k.school === school);

/** Pourquoi ce savoir ne peut pas recevoir un point de plus, ou null. */
export function knowledgeBlocker(k: Knowledge, learned: Learned, earned: number): string | null {
  if ((learned.points[k.id] ?? 0) >= k.max) return "Ce savoir est au maximum.";
  if (k.id === LATER) return "Ce savoir attend l'aurificateur, qui n'existe pas encore.";
  if (earned < k.place[1] * POINTS_PER_LINE) return `Cette ligne s'ouvre après ${k.place[1] * POINTS_PER_LINE} points de savoir obtenus.`;
  const before = k.after.map((id) => knowledgeById.get(id)!);
  if (before.length > 0 && !before.some((b) => (learned.points[b.id] ?? 0) >= b.max)) {
    return `Il faut d'abord finir ${before.map((b) => `« ${b.name} »`).join(" ou ")}.`;
  }
  return null;
}

/** Savoir exclusif d'une autre école, au hasard. */
export function spyOn(school: School, random: Random): string {
  const others = knowledges.filter((k) => k.school && k.school !== school && k.id !== LATER);
  return others[random(others.length)].id;
}

// --- Objectifs ---

// Le code d'origine manque. Ces nombres suivent l'historique d'une vraie classe de cinq membres :
// dix ingrédients de 8 points à l'objectif 1, treize d'environ 14 points au 36.
const FIRST_POINTS = 16;
const POINTS_PER_LEVEL = 0.75;
const FIRST_KINDS = 10;
const LEVELS_PER_KIND = 12;
const MAX_KINDS = 14;
/** Un ingrédient rare n'apparaît que quand il tient largement dans la part d'une classe de cinq. */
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

  // « Trop facile ! » remplace les potions, « Déflation élémentaire » l'élément le plus rare.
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

// --- Dons au puits ---

const FIRE_TO_WATER = 4;
const FIRST_FIRE = 16;

/** Ce que chaque savoir accepte à la place d'un ingrédient demandé, dans l'ordre d'origine. */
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
/** Objets magiques sans prix connu, et part de leur valeur rendue en éléments, d'après Knowledge.hx. */
const UNKNOWN_OBJECT_POINTS = 8;
const objectPoints = (item: string, school: School, random: Random) => {
  const points = pointsOf(item, school) ?? UNKNOWN_OBJECT_POINTS;
  const luck = random(100);
  const factor = luck === 0 ? 2.2 : luck < 6 ? 1.8 : luck < 16 ? 1.1 : luck < 80 ? 1 : 0.85;
  return Math.max(1, Math.round(0.75 * Math.round(points * factor)));
};

/** Vrai si la classe sait échanger cet objet contre un ingrédient encore demandé. */
export function isAccepted(item: string, needs: Need[], learned: Learned): boolean {
  const open = needs.filter((n) => remaining(n) > 0);
  if (open.some((n) => n.item === item)) return true;
  const elements = open.filter((n) => rankOfElement(n.item) !== null);
  if (powerOf(learned, RANDOM) && itemInfo(item)?.playable) return elements.length > 0;
  return swaps(learned).some((s) => s.accepts(item) && elements.some((n) => (s.into ? n.item === s.into(item) : s.ranks!(rankOfElement(n.item)!))));
}
/** Vrai si des kubors peuvent encore remplacer un élément. */
export const acceptsPayment = (needs: Need[], learned: Learned) =>
  powerOf(learned, PAYMENT) > 0 && needs.some((n) => remaining(n) > 0 && rankOfElement(n.item) !== null);

export type Contribution = { needs: Need[]; used: Quantities; payments: number; given: Quantities; powers: string[] };

/** Remplit l'objectif avec l'offre d'un joueur. Ce qui ne sert à rien n'est pas pris. */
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

// --- Fin de la lutte ---

/** Rouages offerts aux dix premières classes, et points de grade. */
export const EXTRA_WHEELS = [5, 5, 3, 2, 2, 1, 1, 1, 1, 1];
export const gradeWon = (rank: number) => Math.max(0, 11 - rank);
/** Chaque objectif rapporte à l'école cinq points par membre. */
export const SCHOOL_POINTS_PER_MEMBER = 5;
export const JOKER_COST_PER_MEMBER = 2500;

/** Rouages qu'on peut placer sur une ligne, selon le rang de l'école : 2 pour la quatrième, 14 pour la première. */
const STEPS_BY_SCHOOL_RANK = [14, 9, 5, 2];
export const maxSteps = (schoolRank: number) => STEPS_BY_SCHOOL_RANK[schoolRank - 1];
export const LINES = 3;
/** Récompenses atteintes avec ce nombre de rouages sur chaque ligne. */
export const reachedRewards = (lines: number[]) => wheelRewards.filter((r) => r.step < lines[r.line]);
