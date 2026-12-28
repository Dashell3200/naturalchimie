/** Effects of the magic items, ported from fla/game/src/artefact (Motion Twin). */
import {
  cellAt, columnHeight, EMPTY, HEIGHT, isElement, LIMIT, occupied, parseObject, WIDTH,
  type Cell, type Grid, type Placed, type Pos,
} from "./grid.ts";
import type { Rng } from "./rng.ts";

type EffectKind = "same" | "triple" | "quad" | "reverse" | "double";
export type Effect = { kind: EffectKind; left: number; by: string };
/** Moves an effect still has. Color blindness stops one earlier: the next piece is drawn in advance. */
export const movesLeft = ({ kind, left }: Effect): number => (kind === "same" ? left : left + 1);
export type Choice = { by: string; kind: "row" | "column" | "cell" | "roll" | "shift"; options: number[]; row?: number; column?: number };

/** What an item changes in the grid; the engine then applies it. */
export type Outcome = {
  destroyed?: Pos[];
  moved?: { from: Pos; to: Pos }[];
  added?: Placed[];
  changed?: Placed[];
  rewards?: string[];
  effect?: Effect;
  /** Path of the wombat, cell by cell. */
  path?: Pos[];
};

export type Context = { grid: Grid; chain: number[]; rng: Rng; drawElement: () => number };

const range = (from: number, to: number) => Array.from({ length: Math.max(0, to - from) }, (_, i) => from + i);
const ROWS = range(0, HEIGHT);
const COLUMNS = range(0, WIDTH);

const EFFECTS: Record<string, Effect> = {
  "Dalton": { kind: "same", left: 5, by: "Dalton" },
  "Jeseleet(0)": { kind: "triple", left: 5, by: "Jeseleet(0)" },
  "Jeseleet(1)": { kind: "quad", left: 5, by: "Jeseleet(1)" },
  "Delorean(0)": { kind: "reverse", left: 4, by: "Delorean(0)" },
  "Delorean(1)": { kind: "reverse", left: 8, by: "Delorean(1)" },
  "Dollyxir(0)": { kind: "double", left: 3, by: "Dollyxir(0)" },
  "Dollyxir(1)": { kind: "double", left: 6, by: "Dollyxir(1)" },
};

/** These items also change the next piece as soon as they come into play. */
export const earlyEffect = (cell: Cell): Effect | null =>
  typeof cell === "string" && /^(Dalton|Jeseleet)/.test(cell) ? EFFECTS[cell] : null;

const same = (grid: Grid, chain: number[], id: number): Pos[] =>
  occupied(grid).filter(({ cell }) => isElement(cell) && chain[cell] === id).map(({ x, y }) => ({ x, y }));

/** A cell, written as a single number in the player's answers. */
const cellNumber = ({ x, y }: Pos) => y * WIDTH + x;
export const numberedCell = (n: number): Pos => ({ x: n % WIDTH, y: Math.floor(n / WIDTH) });

/** Next question asked to the player, or null when the effect can play out. The grid no longer contains the item. */
export function nextChoice(id: string, grid: Grid, picks: number[]): Choice | null {
  const heights = grid.map(columnHeight);
  const top = Math.max(...heights);
  const { kind } = parseObject(id);
  const ask = (choice: Omit<Choice, "by">): Choice | null => (choice.options.length ? { by: id, ...choice } : null);
  const row = (options: number[]) => ask({ kind: "row", options });
  const filled = COLUMNS.filter((x) => heights[x]);

  switch (kind) {
    case "Teleport":
      if (picks.length < 2) return ask({ kind: "column", options: COLUMNS.filter((x) => x !== picks[0]) });
      return null;
    case "Wombat": case "Tejerkatum": return picks.length ? null : row(range(0, top));
    case "Pistonide": return picks.length ? null : row(range(0, top - 1));
    case "Grenade":
      return id === "Grenade(2)" && !picks.length ? ask({ kind: "cell", options: occupied(grid).filter((c) => c.y < LIMIT).map(cellNumber) }) : null;
    case "Patchinko": {
      // The light starts at the top and runs along each row from left to right.
      const elements = occupied(grid).filter((c) => c.y < LIMIT && isElement(c.cell)).sort((a, b) => b.y - a.y || a.x - b.x);
      return picks.length ? null : ask({ kind: "roll", options: elements.map(cellNumber) });
    }
    case "Slide":
      if (id === "Slide(0)") {
        if (!picks.length) return row(range(0, top));
        return picks.length === 1 ? ask({ kind: "shift", row: picks[0], options: COLUMNS }) : null;
      }
      if (!picks.length) return ask({ kind: "column", options: filled });
      return picks.length === 1 ? ask({ kind: "shift", column: picks[0], options: range(0, heights[picks[0]]) }) : null;
    default: return null;
  }
}

/** Items that act on drop, without falling to the bottom. Null for the others. */
export function dropOutcome(id: string, at: Pos, { grid, chain, rng, drawElement }: Context, picks: number[]): Outcome | null {
  const { kind, arg } = parseObject(id);
  const cells = occupied(grid);
  const inRow = (y: number) => cells.filter((c) => c.y === y);
  const pos = ({ x, y }: Pos) => ({ x, y });

  switch (kind) {
    case "Dalton": case "Jeseleet": case "Delorean": case "Dollyxir": return { effect: { ...EFFECTS[id] } };
    case "Destroyer": return { destroyed: same(grid, chain, Number(arg)) };
    case "Detartrage": return { destroyed: cells.filter((c) => c.x === 0 || c.x === WIDTH - 1).map(pos) };
    case "Protoplop":
      return {
        added: COLUMNS.filter((x) => arg !== "1" || grid[x][LIMIT - 1] === EMPTY).map((x) => ({ x, y: HEIGHT - 3, cell: drawElement() })),
      };
    case "PearGrain":
      return { moved: cells.filter((c) => c.y < LIMIT && (arg === "1" || c.x === at.x)).map((c) => ({ from: pos(c), to: { x: c.x, y: LIMIT - c.y } })) };
    case "Patchinko": {
      if (!picks.length) return {};
      const { x, y } = numberedCell(picks[0]);
      return { destroyed: [{ x, y }], rewards: [`Elt(${chain[grid[x][y] as number]})`] };
    }
    case "Teleport": {
      const [a, b] = picks;
      return { moved: cells.filter((c) => c.x === a || c.x === b).map((c) => ({ from: pos(c), to: { x: c.x === a ? b : a, y: c.y } })) };
    }
    case "Tejerkatum": return picks.length ? { destroyed: inRow(picks[0]).map(pos) } : {};
    case "Pistonide": return picks.length ? { moved: inRow(picks[0]).map((c) => ({ from: pos(c), to: { x: c.x, y: HEIGHT - 3 } })) } : {};
    case "Wombat": return picks.length ? wombat(grid, picks[0], rng) : {};
    case "Slide": {
      if (!picks.length) return {};
      const [line, shift] = picks;
      if (arg === "0") return { moved: inRow(line).map((c) => ({ from: pos(c), to: { x: (c.x + shift) % WIDTH, y: line } })) };
      const height = columnHeight(grid[line]);
      return { moved: cells.filter((c) => c.x === line).map((c) => ({ from: pos(c), to: { x: line, y: (c.y + shift) % height } })) };
    }
    case "Grenade":
      if (arg === "2") return picks.length ? { destroyed: [numberedCell(picks[0])] } : {};
      return null;
    default: return null;
  }
}

/** The wombat nibbles from left to right, with random detours. */
function wombat(grid: Grid, line: number, rng: Rng): Outcome {
  const eaten = grid.map((column) => column.map((cell) => cell !== EMPTY));
  const filled = (x: number, y: number) => eaten[x]?.[y] ?? false;
  const path: Pos[] = [];
  const destroyed: Pos[] = [];
  let [x, y, direction] = [0, line, 1]; // 0 haut, 1 droite, 2 bas
  while (x < WIDTH) {
    path.push({ x, y });
    if (filled(x, y)) destroyed.push({ x, y });
    eaten[x][y] = false;

    const ways: number[] = [];
    if (filled(x, y + 1)) ways.push(0);
    if (filled(x + 1, y)) ways.push(1, 1);
    if (filled(x, y - 1)) ways.push(2, 2, 1);
    if (!filled(x, y - 1) && (direction !== 0 || !ways.length)) {
      direction = y === 0 ? 1 : 2;
      if (direction === 2) {
        y = eaten[x].indexOf(false); // it falls back onto the pile
        continue;
      }
    } else {
      direction = ways.length === 1 && ways[0] === 0 ? 1 : ways[rng.next(ways.length)];
    }
    if (direction === 0) y++;
    else if (direction === 1) x++;
    else y--;
  }
  return { path, destroyed };
}

/** Effect of an item that has just touched the ground, or null if it waits. */
export function landOutcome(id: string, { x, y }: Pos, { grid, chain }: Context): Outcome | null {
  const { kind, arg } = parseObject(id);
  const at = { x, y };
  const below = cellAt(grid, x, y - 1);
  const under = { x, y: y - 1 };

  switch (kind) {
    case "Alchimoth": return { destroyed: [at, ...(isElement(below) ? same(grid, chain, chain[below]) : [])] };
    case "Skater":
      return { destroyed: [at], changed: isElement(below) ? same(grid, chain, chain[below]).map((p) => ({ ...p, cell: "Neutral" })) : [] };
    case "Dynamit":
      return { destroyed: occupied(grid).filter((c) => (arg !== "1" && c.y === y) || (arg !== "0" && c.x === x)).map((c) => ({ x: c.x, y: c.y })) };
    case "Grenade": return arg === "0" ? { destroyed: below === EMPTY ? [at] : [at, under] } : null;
    case "MentorHand": return isElement(below) ? { destroyed: [at, under], rewards: [`Elt(${chain[below]})`] } : { destroyed: [at] };
    case "PolarBomb": return polarBomb(grid, at);
    default: return null;
  }
}

/** Two or more bombs on a row or a column destroy everything between them. */
function polarBomb(grid: Grid, { x, y }: Pos): Outcome | null {
  const lines = [COLUMNS.map((i) => ({ x: i, y })), ROWS.map((i) => ({ x, y: i }))];
  const destroyed = lines.flatMap((line) => {
    const bombs = line.flatMap((p, i) => (grid[p.x][p.y] === "PolarBomb" ? [i] : []));
    if (bombs.length < 2) return [];
    return line.slice(bombs[0], bombs.at(-1)! + 1).filter((p) => grid[p.x][p.y] !== EMPTY);
  });
  return destroyed.length ? { destroyed } : null;
}

/** Delayed-action Charcleur: everything around blows up, except what pressed the button. */
export const pressedOutcome = (grid: Grid, { x, y }: Pos): Outcome => ({
  destroyed: [[0, 0], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1], [1, 0], [1, 1]]
    .map(([dx, dy]) => ({ x: x + dx, y: y + dy }))
    .filter((p) => cellAt(grid, p.x, p.y) !== EMPTY),
});
