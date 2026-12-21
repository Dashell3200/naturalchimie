export const WIDTH = 6;
export const HEIGHT = 11;
/** Une pièce posée à cette hauteur ou plus haut termine la partie. */
export const LIMIT = 7;
export const CHAIN_LENGTH = 12;

export const EMPTY = -1;
/** Vide (-1), position 0 à 11 dans la chaîne du lieu, ou objet noté comme dans l'archive : « Dynamit(1) ». */
export type Cell = number | string;
export type Grid = Cell[][];
export type Pos = { x: number; y: number };
export type Placed = Pos & { cell: Cell };
export type Fall = { x: number; from: number; to: number; cell: Cell };

export const isElement = (cell: Cell): cell is number => typeof cell === "number" && cell !== EMPTY;

/** « Dynamit(1) » donne { kind: "Dynamit", arg: "1" }. */
export function parseObject(id: string): { kind: string; arg: string } {
  const [, kind, arg = ""] = /^(\w+)(?:\((\w+)\))?$/.exec(id) ?? [];
  if (!kind) throw new Error(`objet invalide : ${id}`);
  return { kind, arg };
}

export const emptyGrid = (): Grid => Array.from({ length: WIDTH }, () => new Array<Cell>(HEIGHT).fill(EMPTY));
export const copyGrid = (grid: Grid): Grid => grid.map((column) => [...column]);
export const cellAt = (grid: Grid, x: number, y: number): Cell => grid[x]?.[y] ?? EMPTY;
/** Hauteur occupée d'une colonne stabilisée. */
export const columnHeight = (column: Cell[]) => {
  const y = column.indexOf(EMPTY);
  return y < 0 ? column.length : y;
};

/** Gauche, bas, droite, haut : l'ordre du jeu d'origine. */
export function neighbour({ x, y }: Pos, direction: number): Pos | null {
  const p = [{ x: x - 1, y }, { x, y: y - 1 }, { x: x + 1, y }, { x, y: y + 1 }][direction];
  return p.x >= 0 && p.x < WIDTH && p.y >= 0 && p.y < HEIGHT ? p : null;
}
export const neighbours = (p: Pos): Pos[] => [0, 1, 2, 3].flatMap((d) => neighbour(p, d) ?? []);

/** Toutes les cases occupées, de gauche à droite puis de bas en haut. */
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

/** La case la plus basse, puis la plus à gauche, reçoit le résultat d'une transmutation. */
export const lowestLeft = (cells: Pos[]): Pos =>
  cells.reduce((t, p) => (p.y < t.y || (p.y === t.y && p.x < t.x) ? p : t));

/** Valeur d'un élément : 1, 3, 9, ... 177147. Un objet ne rapporte rien. */
export const cellPoints = (cell: Cell) => (isElement(cell) ? 3 ** cell : 0);
