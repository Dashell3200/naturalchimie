import { maxCol, pieceCells, type Drop, type Game } from "../../engine/game.ts";
import { EMPTY, isElement, LIMIT, type Grid } from "../../engine/grid.ts";

const NEIGHBOURS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/** Note un coup : les voisins identiques d'abord, puis la place qui reste au-dessus. */
function rate(grid: Grid, cells: NonNullable<ReturnType<typeof pieceCells>>): number {
  const heights = grid.map((column) => column.findLastIndex((cell) => cell !== EMPTY) + 1);
  const landed = [...cells].sort((a, b) => a.y - b.y).map(({ x, cell }) => ({ x, y: heights[x]++, cell }));
  const at = (x: number, y: number) => landed.find((c) => c.x === x && c.y === y)?.cell ?? grid[x]?.[y];
  const pairs = landed.reduce((n, { x, y, cell }) => n + (isElement(cell) ? NEIGHBOURS.filter(([dx, dy]) => at(x + dx, y + dy) === cell).length : 0), 0);
  const top = Math.max(...landed.map((c) => c.y));
  return pairs * 3 - top - (top >= LIMIT ? 100 : 0);
}

/** Le coup que joue la démonstration. */
export function bestDrop({ state: { current, grid } }: Game): Drop {
  let best = { drop: { col: 0, rotation: 0 }, rating: -Infinity };
  for (let rotation = 0; rotation < 4; rotation++) {
    for (let col = 0; col <= maxCol(current, rotation); col++) {
      const rating = rate(grid, pieceCells(current, { col, rotation })!);
      if (rating > best.rating) best = { drop: { col, rotation }, rating };
    }
  }
  return best.drop;
}
