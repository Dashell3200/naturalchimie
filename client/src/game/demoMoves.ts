import { maxCol, pieceCells, type Drop, type Game } from "@naturalchimie/common/engine/game.ts";
import { EMPTY, isElement, LIMIT, type Grid } from "@naturalchimie/common/engine/grid.ts";

const NEIGHBOURS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/** Scores a move: identical neighbours first, then the room left above. */
function rate(grid: Grid, cells: NonNullable<ReturnType<typeof pieceCells>>): number {
  const heights = grid.map((column) => column.findLastIndex((cell) => cell !== EMPTY) + 1);
  const landed = [...cells].sort((a, b) => a.y - b.y).map(({ x, cell }) => ({ x, y: heights[x]++, cell }));
  const at = (x: number, y: number) => landed.find((c) => c.x === x && c.y === y)?.cell ?? grid[x]?.[y];
  const pairs = landed.reduce((n, { x, y, cell }) => n + (isElement(cell) ? NEIGHBOURS.filter(([dx, dy]) => at(x + dx, y + dy) === cell).length : 0), 0);
  const top = Math.max(...landed.map((c) => c.y));
  return pairs * 3 - top - (top >= LIMIT ? 100 : 0);
}

/** The move the demo plays. */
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
