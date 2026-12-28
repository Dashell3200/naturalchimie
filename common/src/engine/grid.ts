export const WIDTH = 6;
export const HEIGHT = 11;
/** A piece placed at this height or higher ends the play. */
export const LIMIT = 7;
export const CHAIN_LENGTH = 12;
/** The first eight elements are the same everywhere and known to all: only the last four are to be discovered. */
export const KNOWN_CHAIN = 8;

export const EMPTY = -1;
/** Empty (-1), position 0 to 11 in the place's chain, or item written as in the archive: « Dynamit(1) ». */
export type Cell = number | string;
export type Grid = Cell[][];
export type Pos = { x: number; y: number };
export type Placed = Pos & { cell: Cell };
export type Fall = { x: number; from: number; to: number; cell: Cell };

export const isElement = (cell: Cell): cell is number => typeof cell === "number" && cell !== EMPTY;

/** « Dynamit(1) » gives { kind: "Dynamit", arg: "1" }. */
export function parseObject(id: string): { kind: string; arg: string } {
  const [, kind, arg = ""] = /^(\w+)(?:\((.+)\))?$/.exec(id) ?? [];
  if (!kind) throw new Error(`objet invalide : ${id}`);
  return { kind, arg };
}

export const emptyGrid = (): Grid => Array.from({ length: WIDTH }, () => new Array<Cell>(HEIGHT).fill(EMPTY));
export const copyGrid = (grid: Grid): Grid => grid.map((column) => [...column]);
export const cellAt = (grid: Grid, x: number, y: number): Cell => grid[x]?.[y] ?? EMPTY;
/** Occupied height of a settled column. */
export const columnHeight = (column: Cell[]) => {
  const y = column.indexOf(EMPTY);
  return y < 0 ? column.length : y;
};

/** Left, down, right, up: the order of the original game. */
export function neighbour({ x, y }: Pos, direction: number): Pos | null {
  const p = [{ x: x - 1, y }, { x, y: y - 1 }, { x: x + 1, y }, { x, y: y + 1 }][direction];
  return p.x >= 0 && p.x < WIDTH && p.y >= 0 && p.y < HEIGHT ? p : null;
}
export const neighbours = (p: Pos): Pos[] => [0, 1, 2, 3].flatMap((d) => neighbour(p, d) ?? []);

/** All occupied cells, from left to right then from bottom to top. */
export const occupied = (grid: Grid): Placed[] =>
  grid.flatMap((column, x) => column.flatMap((cell, y) => (cell === EMPTY ? [] : [{ x, y, cell }])));

export function applyGravity(grid: Grid): Fall[] {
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

export type Corner = "bottomLeft" | "bottomRight" | "topLeft" | "topRight";
/** The cell that receives the result of a transmutation: the lowest, then the leftmost, unless the wind decides otherwise. */
export function targetCell(cells: Pos[], corner: Corner = "bottomLeft"): Pos {
  const up = corner.startsWith("top") ? -1 : 1;
  const right = corner.endsWith("Right") ? -1 : 1;
  return cells.reduce((t, p) => ((p.y - t.y) * up < 0 || (p.y === t.y && (p.x - t.x) * right < 0) ? p : t));
}

/** Value of an element: 1, 3, 9, ... 177147. An item scores nothing. */
export const cellPoints = (cell: Cell) => (isElement(cell) ? 3 ** cell : 0);
