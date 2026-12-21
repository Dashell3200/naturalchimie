import { describe, expect, it } from "vitest";
import { cellPoints, EMPTY, Game, HEIGHT, LIMIT, maxCol, NEUTRAL, pieceCells, WIDTH, type GameConfig } from "../src/engine/game.ts";
import { decodeDrop, encodeDrop, replay } from "../src/engine/replay.ts";

const config: GameConfig = {
  chain: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  weights: [18, 18, 18, 18, 12, 8, 7, 5, 4, 1, 1, 0],
  pieces: [{ neutral: false, weight: 4500 }, { neutral: true, weight: 500 }],
};
const seed = "00112233445566778899aabbccddeeff";

/** Prépare une grille à partir de colonnes lues du bas vers le haut. */
function setup(columns: number[][], current: [number, number]) {
  const game = new Game(config, seed);
  columns.forEach((cells, x) => cells.forEach((cell, y) => (game.state.grid[x][y] = cell)));
  game.state.current = current;
  return game;
}

function playRandomly(seedHex: string) {
  const game = new Game(config, seedHex);
  let drops = "";
  for (let i = 0; !game.state.over; i++) {
    const rotation = (i * 7) % 4;
    const drop = { rotation, col: (i * 5) % (maxCol(rotation) + 1) };
    drops += encodeDrop(drop);
    game.drop(drop);
  }
  return { game, drops };
}

describe("transmutation", () => {
  it("fusionne trois éléments dans la case la plus basse, puis la plus à gauche", () => {
    const game = setup([[], [0]], [0, 0]);
    game.drop({ col: 2, rotation: 0 });
    expect(game.state.grid[1][0]).toBe(1);
    expect(game.state.grid[2][0]).toBe(EMPTY);
    expect(game.state.grid[3][0]).toBe(EMPTY);
    expect(game.state.score).toBe(3);
  });

  it("ne fusionne pas deux éléments, ni des éléments en diagonale", () => {
    const game = setup([[0], [1, 0]], [2, 0]);
    game.drop({ col: 4, rotation: 0 });
    expect(game.state.grid[0][0]).toBe(0);
    expect(game.state.score).toBe(1 + 3 + 1 + 9 + 1);
  });

  it("enchaîne les réactions et ajoute 10 points par réaction après la première", () => {
    const game = setup([[1], [1]], [0, 0]);
    game.state.grid[2][0] = 0;
    // Les trois 0 donnent un 1 en colonne 2, qui rejoint les deux 1 voisins.
    const steps = game.drop({ col: 3, rotation: 0 });
    expect(steps.filter((s) => s.type === "merge")).toHaveLength(2);
    expect(game.state.grid[0][0]).toBe(2);
    expect(game.state.score).toBe(9 + 10);
  });

  it("ne transmute jamais le dernier élément de la chaîne", () => {
    const game = setup([[11], [11], [11]], [0, 1]);
    game.drop({ col: 4, rotation: 0 });
    expect(game.state.grid.slice(0, 3).map((c) => c[0])).toEqual([11, 11, 11]);
  });

  it("détruit les blocs neutres voisins d'une transmutation, et eux seuls", () => {
    const game = setup([[NEUTRAL], [0], [], [], [], [NEUTRAL]], [0, 0]);
    game.drop({ col: 2, rotation: 0 });
    expect(game.state.grid[0][0]).toBe(EMPTY);
    expect(game.state.grid[5][0]).toBe(NEUTRAL);
  });

  it("débloque l'élément suivant quand il est créé pour la première fois", () => {
    const game = setup([[2], [2]], [2, 0]);
    expect(game.state.level).toBe(3);
    game.drop({ col: 2, rotation: 0 });
    expect(game.state.level).toBe(4);
  });
});

describe("pièce", () => {
  it("tourne dans le même ordre que le jeu d'origine", () => {
    const at = (rotation: number) => pieceCells([1, 2], { col: 2, rotation })!.map((c) => [c.cell, c.x - 2, HEIGHT - 1 - c.y]);
    expect(at(0)).toEqual([[1, 0, 0], [2, 1, 0]]);
    expect(at(1)).toEqual([[1, 0, 0], [2, 0, 1]]);
    expect(at(2)).toEqual([[1, 1, 0], [2, 0, 0]]);
    expect(at(3)).toEqual([[1, 0, 1], [2, 0, 0]]);
  });

  it("refuse les coups hors de la grille", () => {
    expect(pieceCells([0, 0], { col: WIDTH - 1, rotation: 0 })).toBeNull();
    expect(pieceCells([0, 0], { col: WIDTH - 1, rotation: 1 })).not.toBeNull();
    for (const letter of ["F", "R", "Y", "@", "a"]) expect(() => decodeDrop(letter)).toThrow();
  });
});

describe("fin de partie", () => {
  it("s'arrête quand un élément reste au-dessus de la limite", () => {
    const column = [0, 1, 0, 1, 0, 1];
    const game = setup([column], [2, 3]);
    game.drop({ col: 0, rotation: 1 });
    expect(game.state.grid[0][LIMIT]).toBe(2);
    expect(game.state.over).toBe(true);
    expect(() => game.drop({ col: 0, rotation: 0 })).toThrow("partie terminée");
  });

  it("continue si une réaction fait repasser sous la limite", () => {
    const game = setup([[0, 1, 0, 1, 0, 2]], [2, 2]);
    game.drop({ col: 0, rotation: 1 });
    expect(game.state.over).toBe(false);
  });
});

describe("rejeu", () => {
  it("retrouve exactement la partie jouée", () => {
    for (let i = 0; i < 200; i++) {
      const seedHex = (i * 0x9e3779b1).toString(16).padStart(32, "0");
      const { game, drops } = playRandomly(seedHex);
      const { config: _, ...state } = replay(config, seedHex, drops).state;
      expect(game.state).toMatchObject(state);
    }
  });

  it("garde une grille cohérente : aucun trou, aucune réaction en attente", () => {
    const { game } = playRandomly(seed);
    for (const column of game.state.grid) {
      const top = column.findLastIndex((c) => c !== EMPTY);
      expect(column.slice(0, top + 1)).not.toContain(EMPTY);
    }
    const points = game.state.grid.flat().reduce((sum, c) => sum + cellPoints(c), 0);
    expect(game.state.score).toBe(points + game.state.bonus);
  });

  it("reste stable : ce résultat figé change si une règle change", () => {
    const { game, drops } = playRandomly(seed);
    expect({ drops: drops.length, score: game.state.score, level: game.state.level }).toMatchInlineSnapshot(`
      {
        "drops": 13,
        "level": 3,
        "score": 102,
      }
    `);
  });

  it("n'ajoute que des éléments débloqués, avec des blocs neutres de temps en temps", () => {
    const seen = new Set<number>();
    for (let i = 0; i < 300; i++) {
      const { state } = new Game(config, i.toString(16).padStart(32, "0"));
      for (const cell of [...state.current, ...state.next]) seen.add(cell);
    }
    expect([...seen].sort((a, b) => a - b)).toEqual([0, 1, 2, NEUTRAL]);
  });
});
