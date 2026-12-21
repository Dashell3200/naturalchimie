/**
 * Règles du mode normal, portées de Stage.hx, Group.hx et GameMode.hx (Motion Twin).
 * Ce module ne dépend ni de l'affichage, ni de l'horloge, ni de Math.random :
 * le navigateur et le serveur obtiennent le même résultat à partir des mêmes coups.
 */
import { createRng, pickWeighted, type Rng } from "./rng.ts";

export const WIDTH = 6;
export const HEIGHT = 11;
/** Une pièce posée à cette hauteur ou plus haut termine la partie. */
export const LIMIT = 7;
export const CHAIN_LENGTH = 12;
const START_LEVEL = 3;
const MIN_GROUP = 3;
const COMBO_BONUS = 10;

export const EMPTY = -1;
/** Bloc neutre : ne se transmute pas, disparaît à côté d'une transmutation. */
export const NEUTRAL = 100;
/** Vide, bloc neutre ou position 0 à 11 dans la chaîne du lieu. */
export type Cell = number;
export type Grid = Cell[][];
export type Pos = { x: number; y: number };

export type GameConfig = {
  /** Identifiants des 12 éléments de la chaîne. */
  chain: number[];
  /** Poids de tirage de chaque position de la chaîne. */
  weights: number[];
  /** Pièces possibles : une paire, avec ou sans blocs neutres. */
  pieces: { neutral: boolean; weight: number }[];
};

/** Les deux cases de la paire ; `a` est à gauche à la rotation 0. */
export type Piece = [a: Cell, b: Cell];
export type Drop = { col: number; rotation: number };
export type Fall = { x: number; from: number; to: number; cell: Cell };
export type Merge = { cells: Pos[]; target: Pos; from: Cell; to: Cell };
export type Step =
  | { type: "fall"; falls: Fall[]; grid: Grid }
  | { type: "merge"; merges: Merge[]; destroyed: Pos[]; grid: Grid };

export type GameState = {
  readonly config: GameConfig;
  grid: Grid;
  current: Piece;
  next: Piece;
  /** Nombre d'éléments débloqués, 3 au départ. */
  level: number;
  bonus: number;
  score: number;
  drops: number;
  over: boolean;
};

export class Game {
  readonly state: GameState;
  readonly #rng: Rng;

  constructor(config: GameConfig, seed: string) {
    if (config.chain.length !== CHAIN_LENGTH || config.weights.length !== CHAIN_LENGTH) {
      throw new Error("chaîne invalide");
    }
    this.#rng = createRng(seed);
    this.state = {
      config,
      grid: Array.from({ length: WIDTH }, () => new Array<Cell>(HEIGHT).fill(EMPTY)),
      current: [EMPTY, EMPTY],
      next: [EMPTY, EMPTY],
      level: START_LEVEL,
      bonus: 0,
      score: 0,
      drops: 0,
      over: false,
    };
    this.state.current = this.#drawPiece();
    this.state.next = this.#drawPiece();
  }

  drop({ col, rotation }: Drop): Step[] {
    const s = this.state;
    if (s.over) throw new Error("partie terminée");
    const cells = pieceCells(s.current, { col, rotation });
    if (!cells) throw new Error("coup invalide");

    for (const { x, y, cell } of cells) s.grid[x][y] = cell;
    s.drops++;

    const steps: Step[] = [];
    let combo = 0;
    for (;;) {
      const falls = applyGravity(s.grid);
      if (falls.length) steps.push({ type: "fall", falls, grid: copyGrid(s.grid) });
      const step = this.#transmute();
      if (!step) break;
      steps.push(step);
      combo++;
    }

    s.bonus += Math.max(combo - 1, 0) * COMBO_BONUS;
    s.score = s.bonus + gridPoints(s.grid);
    s.over = s.grid.some((column) => column[LIMIT] !== EMPTY);
    if (!s.over) {
      s.current = s.next;
      s.next = this.#drawPiece();
    }
    return steps;
  }

  #transmute(): Step | null {
    const s = this.state;
    const merges: Merge[] = [];
    const destroyed = new Map<string, Pos>();

    for (const group of findGroups(s.grid)) {
      const from = s.grid[group[0].x][group[0].y];
      if (group.length < MIN_GROUP || from === CHAIN_LENGTH - 1) continue;
      const target = group.reduce((t, p) => (p.y < t.y || (p.y === t.y && p.x < t.x) ? p : t));
      merges.push({ cells: group, target, from, to: from + 1 });
      for (const p of group) {
        for (const n of neighbours(p)) {
          if (s.grid[n.x][n.y] === NEUTRAL) destroyed.set(`${n.x},${n.y}`, n);
        }
      }
    }
    if (!merges.length) return null;

    for (const m of merges) {
      for (const p of m.cells) s.grid[p.x][p.y] = EMPTY;
      s.grid[m.target.x][m.target.y] = m.to;
      if (m.to >= s.level && m.to < CHAIN_LENGTH) s.level++;
    }
    for (const p of destroyed.values()) s.grid[p.x][p.y] = EMPTY;
    return { type: "merge", merges, destroyed: [...destroyed.values()], grid: copyGrid(s.grid) };
  }

  #drawPiece(): Piece {
    const { weights, pieces } = this.state.config;
    const pool = weights.slice(0, Math.min(this.state.level, CHAIN_LENGTH - 1));
    const { neutral } = pieces[pickWeighted(this.#rng, pieces.map((p) => p.weight))];

    let neutrals = 0;
    const draw = (): Cell => {
      if (!neutral) return pickWeighted(this.#rng, pool);
      // Chaque bloc neutre déjà tiré rend le suivant moins probable.
      const chance = Math.trunc(weights[0] / (neutrals + 1) ** 2);
      const i = pickWeighted(this.#rng, [chance, ...pool]) - 1;
      if (i >= 0) return i;
      neutrals++;
      return NEUTRAL;
    };
    const first = draw();
    return [first, draw()];
  }
}

export const isVertical = (rotation: number) => rotation % 2 === 1;
export const maxCol = (rotation: number) => WIDTH - (isVertical(rotation) ? 1 : 2);

/** Cases occupées au-dessus de la grille au moment du lâcher, ou null si le coup sort du jeu. */
export function pieceCells([a, b]: Piece, { col, rotation }: Drop) {
  const valid = Number.isInteger(col) && Number.isInteger(rotation) && rotation >= 0 && rotation < 4;
  if (!valid || col < 0 || col > maxCol(rotation)) return null;
  const top = HEIGHT - 1;
  switch (rotation) {
    case 0: return [{ x: col, y: top, cell: a }, { x: col + 1, y: top, cell: b }];
    case 1: return [{ x: col, y: top, cell: a }, { x: col, y: top - 1, cell: b }];
    case 2: return [{ x: col + 1, y: top, cell: a }, { x: col, y: top, cell: b }];
    default: return [{ x: col, y: top - 1, cell: a }, { x: col, y: top, cell: b }];
  }
}

/** Valeur d'un élément : 1, 3, 9, ... 177147. */
export const cellPoints = (cell: Cell) => (cell >= 0 && cell < CHAIN_LENGTH ? 3 ** cell : 0);

function gridPoints(grid: Grid): number {
  return grid.flat().reduce((sum, cell) => sum + cellPoints(cell), 0);
}

function applyGravity(grid: Grid): Fall[] {
  const falls: Fall[] = [];
  grid.forEach((column, x) => {
    let to = 0;
    for (let from = 0; from < HEIGHT; from++) {
      const cell = column[from];
      if (cell === EMPTY) continue;
      if (from !== to) {
        column[to] = cell;
        column[from] = EMPTY;
        falls.push({ x, from, to, cell });
      }
      to++;
    }
  });
  return falls;
}

function findGroups(grid: Grid): Pos[][] {
  const seen = new Set<number>();
  const groups: Pos[][] = [];
  for (let x = 0; x < WIDTH; x++) {
    for (let y = 0; y < HEIGHT; y++) {
      const cell = grid[x][y];
      if (cell === EMPTY || cell === NEUTRAL || seen.has(x * HEIGHT + y)) continue;
      const group: Pos[] = [{ x, y }];
      seen.add(x * HEIGHT + y);
      for (const p of group) {
        for (const n of neighbours(p)) {
          const key = n.x * HEIGHT + n.y;
          if (grid[n.x][n.y] !== cell || seen.has(key)) continue;
          seen.add(key);
          group.push(n);
        }
      }
      groups.push(group);
    }
  }
  return groups;
}

function neighbours({ x, y }: Pos): Pos[] {
  return [{ x: x - 1, y }, { x, y: y - 1 }, { x: x + 1, y }, { x, y: y + 1 }].filter(
    (p) => p.x >= 0 && p.x < WIDTH && p.y >= 0 && p.y < HEIGHT,
  );
}

const copyGrid = (grid: Grid): Grid => grid.map((column) => [...column]);
