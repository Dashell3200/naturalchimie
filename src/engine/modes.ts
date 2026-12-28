/** Modes de jeu spéciaux de quatre lieux, portés de fla/game/src/mode (Motion Twin). */
import { EMPTY, HEIGHT, isElement, LIMIT, neighbours, occupied, parseObject, WIDTH, type Cell, type Corner, type Grid, type Placed, type Pos } from "./grid.ts";
import { pickWeighted, type Rng } from "./rng.ts";

export type Mode = "ice" | "wind" | "dig" | "mission";
export type ModeState =
  /** Le froid monte à chaque pièce et redescend à chaque transmutation. */
  | { mode: "ice"; ice: number }
  /** Le vent choisit la case où apparaît le résultat d'une transmutation. */
  | { mode: "wind"; corner: Corner; calm: number }
  /** Fouilles : il faut briser tous les blocs pour descendre d'un étage. */
  | { mode: "dig"; floor: number; hits: number; found: number }
  /** Trois éléments demandés, à réunir avant la fin du compte à rebours. */
  | { mode: "mission"; wanted: number[]; turns: number; done: number };

// --- Glace (IceAttack.hx) ---
export const ICE_START = 3;
export const ICE_LIMIT = 7;
export const melt = (ice: number) => (ice <= ICE_START ? Math.max(ice - 1, 0) : ICE_START);

// --- Vent (Wind.hx) ---
const CORNERS: Corner[] = ["bottomLeft", "bottomRight", "topLeft", "topRight"];
const CALM = 17;
const MIN_CALM = 3;
export function blow(wind: Extract<ModeState, { mode: "wind" }>, rng: Rng) {
  if (rng.next(wind.calm) > 0) {
    wind.calm = Math.max(MIN_CALM, wind.calm - 1);
    return;
  }
  const others = CORNERS.filter((c) => c !== wind.corner);
  wind.corner = others[rng.next(others.length)];
  wind.calm = CALM;
}

// --- Fouilles (Dig.hx) ---
export const POINTS_PER_BLOCK = 100;
const COMMON_REWARDS = 17;
const REWARDS: [number, string][] = [
  [300, "Elt(0)"], [340, "Elt(1)"], [340, "Elt(2)"], [500, "Elt(3)"], [500, "Elt(4)"], [300, "Elt(5)"], [360, "Elt(6)"], [300, "Elt(7)"], [140, "Elt(8)"],
  [60, "Elt(12)"], [60, "Elt(16)"], [60, "Elt(20)"], [60, "Elt(24)"], [6, "Elt(9)"], [4, "Elt(10)"], [260, "Pa"], [300, "Stamp"],
  [3, "Elt(11)"], [120, "Alchimoth"], [120, "Dynamit(0)"], [80, "Dynamit(1)"], [10, "Dynamit(2)"], [130, "Protoplop(0)"], [100, "Protoplop(1)"],
  [80, "PearGrain(0)"], [2, "PearGrain(1)"], [1, "Dalton"], [100, "Wombat"], [1, "MentorHand"], [120, "Jeseleet(0)"], [40, "Jeseleet(1)"],
  [80, "Delorean(0)"], [1, "Dollyxir(0)"], [5, "RazKroll"], [110, "Detartrage"], [135, "Grenade(0)"], [60, "Grenade(1)"], [2, "Teleport"],
  [120, "PolarBomb"], [2, "Pistonide"], [1, "Tejerkatum"], [1, "Patchinko"],
];
/** Part des blocs de solidité 1 à 4, étage par étage. */
const BLOCK_SHARES = [
  [45, 25, 25, 5], [25, 45, 25, 5], [20, 45, 25, 10], [20, 40, 25, 15], [17, 43, 25, 15], [15, 38, 27, 20], [14, 33, 29, 24], [11, 29, 33, 27],
  [11, 29, 30, 30], [12, 30, 28, 35], [12, 30, 28, 35], [10, 22, 28, 40], [10, 20, 30, 40], [5, 15, 30, 50], [0, 20, 30, 50],
];
/** Hauteur des six colonnes, puis hauteur qu'on peut encore ajouter partout, puis retournement permis. */
const PATTERNS: [string, number, boolean][] = [
  ["012345", 2, true], ["123456", 1, true], ["120456", 1, true], ["234567", 0, true], ["321123", 4, false], ["021120", 5, false], ["022100", 5, true], ["033000", 4, true],
  ["032022", 4, true], ["033010", 4, true], ["033020", 4, true], ["033010", 4, true], ["032302", 4, true], ["304403", 3, false], ["314122", 3, true], ["030110", 4, true],
  ["121212", 5, true], ["202020", 4, true], ["341143", 3, true], ["362254", 1, true], ["434425", 2, true], ["563330", 1, true], ["753100", 0, true], ["642001", 1, true],
];

/** Blocs et trouvailles d'un nouvel étage. */
export function digFloor(dig: Extract<ModeState, { mode: "dig" }>, rng: Rng): Placed[] {
  const { floor } = dig;
  const random = (bound: number) => (bound > 0 ? rng.next(bound) : 0);
  const [pattern, slack, canFlip] = PATTERNS[rng.next(PATTERNS.length)];
  const heights = [...pattern].map(Number);
  const uneven = floor > 2 ? rng.next(2) : 0;
  let extra = 0;
  if (slack > 0) {
    extra = random(slack);
    const half = Math.trunc(slack / 2);
    if (floor >= 4) extra = slack - rng.next(2) - uneven;
    else if (floor > 2) extra = Math.min(extra + random(half), slack - uneven);
    else extra = Math.trunc(Math.min(extra + slack / 2 + random(half), slack - uneven));
  }

  const total = heights.reduce((sum, h) => sum + h, 0) + Math.trunc((extra + uneven / 2) * WIDTH);
  const left = BLOCK_SHARES[Math.min(floor, BLOCK_SHARES.length - 1)]
    .map((share, i) => ({ cell: `Block(${i + 1})`, count: Math.trunc((total / 100) * share) }))
    .filter((b) => b.count > 0);
  const blocks: Cell[] = [];
  while (left.length) {
    const i = rng.next(left.length);
    blocks.push(left[i].cell);
    if (--left[i].count === 0) left.splice(i, 1);
  }
  hideRewards(dig, blocks, rng);

  if (canFlip && rng.next(2) === 0) heights.reverse();
  return heights.flatMap((h, x) => {
    const n = Math.min(Math.max(0, h + extra + rng.next(uneven + 1) * (rng.next(2) * 2 - 1)), LIMIT - 1);
    return Array.from({ length: n }, (_, y) => ({ x, y, cell: blocks.shift() ?? `Block(${rng.next(4) + 1})` }));
  });
}

/** Remplace de zéro à trois blocs par une trouvaille. */
function hideRewards(dig: Extract<ModeState, { mode: "dig" }>, blocks: Cell[], rng: Rng) {
  const { floor } = dig;
  const deep = 10 + Math.trunc(dig.found / 4);
  const [chance, range, rare] = [[0, 2, 200], [8, 10, 8], [8, 10, 7], [8, deep, 6], [8, deep, 6]][floor] ?? [8, deep, 5];
  for (let n = 1; n < 4; n++) {
    if (rng.next(range * n) > chance) return;
    const table = rng.next(rare) === 0 ? REWARDS : REWARDS.slice(0, COMMON_REWARDS);
    const reward = table[pickWeighted(rng, table.map(([weight]) => weight))][1];
    const free = blocks.flatMap((b, i) => (String(b).startsWith("Block") ? [i] : []));
    if (!free.length) return;
    blocks[free[rng.next(free.length)]] = `DigReward(${reward})`;
    dig.found++;
  }
}

export const hasBlocks = (grid: Grid) => occupied(grid).some(({ cell }) => typeof cell === "string" && parseObject(cell).kind === "Block");

// --- Missions (Mission.hx) ---
const MISSION_SIZE = 3;
export function newMission(mission: Extract<ModeState, { mode: "mission" }>, drawElement: () => number, rng: Rng) {
  mission.wanted = Array.from({ length: MISSION_SIZE }, drawElement);
  // Le dernier élément diffère du précédent, sauf malchance répétée.
  for (let i = 0; i < 20 && mission.wanted[2] === mission.wanted[1]; i++) mission.wanted[2] = drawElement();
  mission.turns = Math.trunc(Math.max(5, 13 - mission.done * 0.07)) + (rng.next(2) * 2 - 1) * rng.next(3);
}

/** Cherche les éléments demandés, reliés entre eux dans n'importe quel ordre. */
export function findMission(grid: Grid, wanted: number[]): Pos[] | null {
  const extend = (cells: Pos[], missing: number[]): Pos[] | null => {
    if (!missing.length) return cells;
    for (const from of cells) {
      for (const n of neighbours(from)) {
        const i = missing.indexOf(grid[n.x][n.y] as number);
        if (i < 0 || cells.some((c) => c.x === n.x && c.y === n.y)) continue;
        const found = extend([...cells, n], missing.toSpliced(i, 1));
        if (found) return found;
      }
    }
    return null;
  };
  for (const { x, y, cell } of occupied(grid)) {
    const i = isElement(cell) ? wanted.indexOf(cell) : -1;
    const found = i < 0 ? null : extend([{ x, y }], wanted.toSpliced(i, 1));
    if (found) return found;
  }
  return null;
}

/** Une mission manquée fait pleuvoir un élément sur chaque colonne qui a encore de la place. */
export const missionRain = (grid: Grid, drawElement: () => number): Placed[] =>
  grid.flatMap((column, x) => (column[LIMIT - 1] === EMPTY ? [{ x, y: HEIGHT - 3, cell: drawElement() }] : []));

export function startMode(mode: Mode, drawElement: () => number, rng: Rng): ModeState {
  switch (mode) {
    case "ice": return { mode, ice: ICE_START };
    case "wind": return { mode, corner: CORNERS[rng.next(CORNERS.length)], calm: CALM };
    case "dig": return { mode, floor: 0, hits: 0, found: 0 };
    case "mission": {
      const mission = { mode, wanted: [], turns: 0, done: 0 };
      newMission(mission, drawElement, rng);
      return mission;
    }
  }
}
