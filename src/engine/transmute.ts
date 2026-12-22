/** Recherche des groupes à transmuter, portée de Stage.check, GameMode.transformInfos et artefact/Empty. */
import { cellAt, CHAIN_LENGTH, isElement, neighbour, neighbours, parseObject, targetCell, type Cell, type Corner, type Grid, type Pos } from "./grid.ts";
import type { Rng } from "./rng.ts";

const MIN_GROUP = 3;
export type Merge = { cells: Pos[]; target: Pos; from: Cell; to: Cell };

type Group = { cells: Pos[]; from: Cell; to: Cell };
type Options = {
  chain: number[];
  reverse: boolean;
  double: boolean;
  rng: Rng;
  corner?: Corner;
  /** Groupe déjà choisi, qui passe avant tous les autres. */
  first?: Group | null;
};

export function findMerges(grid: Grid, { chain, reverse, double, rng, corner, first }: Options): Merge[] {
  const taken = new Set<string>();
  const take = (cells: Pos[]) => cells.forEach((p) => taken.add(`${p.x},${p.y}`));
  const isTaken = (p: Pos) => taken.has(`${p.x},${p.y}`);
  const groups: Group[] = first ? [first] : [];
  if (first) take(first.cells);

  // Les bouteilles vides cherchent leurs ingrédients avant les groupes ordinaires.
  grid.forEach((column, x) =>
    column.forEach((cell, y) => {
      if (cell !== "Empty" || isTaken({ x, y })) return;
      const found = fillBottle(grid, chain, { x, y }, isTaken);
      if (!found) return;
      take(found.cells);
      groups.push({ ...found, from: cell });
    }),
  );
  grid.forEach((column, x) =>
    column.forEach((cell, y) => {
      if (!isElement(cell) || isTaken({ x, y })) return;
      const cells = [{ x, y }];
      take(cells);
      for (const p of cells) {
        for (const n of neighbours(p)) {
          if (grid[n.x][n.y] !== cell || isTaken(n)) continue;
          take([n]);
          cells.push(n);
        }
      }
      const isEnd = cell === (reverse ? 0 : CHAIN_LENGTH - 1);
      if (cells.length >= MIN_GROUP && !isEnd) groups.push({ cells, from: cell, to: cell + (reverse ? -1 : 1) });
    }),
  );

  return groups.flatMap(({ cells, from, to }): Merge[] => {
    const target = targetCell(cells, corner);
    if (!double) return [{ cells, target, from, to }];
    // Dollyxir : le reste du groupe forme un second élément, parfois raté.
    const rest = cells.filter((p) => p !== target);
    const close = rest.filter((p) => Math.abs(p.x - target.x) + Math.abs(p.y - target.y) === 1);
    const second = targetCell(close.length ? close : rest, corner);
    let copy = to;
    if (isElement(from) && isElement(to) && rng.next(15 - to) === 0) copy = rng.next(from);
    return [{ cells: [target], target, from, to }, { cells: rest, target: second, from, to: copy }];
  });
}

const BOTTLES = [
  { from: [1, 1, 12], to: "QuestObj(geminishregular)" },
  { from: [6, 6, 13], to: "QuestObj(milk)" },
  { from: [4, 4, 7], to: "QuestObj(menthol)" },
  { from: [0, 1, 2], to: "CountBlock(4)" },
];
const WAYS = [
  [0, 1, 2, 3], [0, 1, 3, 2], [0, 2, 1, 3], [0, 2, 3, 1], [1, 0, 2, 3], [1, 0, 3, 2], [1, 2, 0, 3], [1, 2, 3, 0],
  [2, 1, 0, 3], [2, 1, 3, 0], [2, 0, 1, 3], [2, 0, 3, 1], [3, 1, 2, 0], [3, 1, 0, 2], [3, 2, 1, 0], [3, 2, 0, 1],
];

function fillBottle(grid: Grid, chain: number[], bottle: Pos, isTaken: (p: Pos) => boolean) {
  for (const { from, to } of BOTTLES) {
    for (const way of WAYS) {
      const missing = [...from];
      const cells = [bottle];
      const search = (p: Pos, directions: number[]): boolean =>
        directions.some((d) => {
          const n = neighbour(p, d);
          if (!n || isTaken(n) || cells.some((c) => c.x === n.x && c.y === n.y)) return false;
          const cell = grid[n.x][n.y];
          const i = isElement(cell) ? missing.indexOf(chain[cell]) : -1;
          if (i < 0) return false;
          missing.splice(i, 1);
          cells.push(n);
          return !missing.length || search(n, [0, 1, 2, 3]);
        });
      if (search(bottle, way)) return { cells, to };
    }
  }
  return null;
}

export type Collateral = Pos & { cell: string; to: Cell | null; reward: boolean };

/** Objets touchés par une transmutation voisine : blocs abîmés, trouvailles ramassées. */
export function findCollaterals(grid: Grid, chain: number[], merges: Merge[]): Collateral[] {
  const found = new Map<string, Collateral>();
  for (const p of merges.flatMap((m) => m.cells)) {
    const source = grid[p.x][p.y];
    for (const n of neighbours(p)) {
      const cell = cellAt(grid, n.x, n.y);
      if (typeof cell !== "string") continue;
      const { kind, arg } = parseObject(cell);
      const add = (to: Cell | null, reward: boolean) => found.set(`${n.x},${n.y}`, { ...n, cell, to, reward });
      const id = isElement(source) ? chain[source] : -1;
      switch (kind) {
        case "Neutral": add(null, false); break;
        case "Block": case "CountBlock": add(Number(arg) > 1 ? `${kind}(${Number(arg) - 1})` : null, false); break;
        case "DigReward": add(null, true); break;
        case "Catz": case "Choco": case "SnowBall": case "NowelBall": case "Pumpkin": if (id >= 0) add(null, true); break;
        case "QuestObj":
          if (arg === "corb" ? id === 4 : arg === "feuille" || arg === "pickRedSkat" ? id >= 4 : true) add(null, true);
      }
    }
  }
  return [...found.values()];
}
