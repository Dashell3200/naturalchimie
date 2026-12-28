import { describe, expect, it } from "vitest";
import { Game, maxCol, type GameConfig, type Piece } from "@naturalchimie/common/engine/game.ts";
import { EMPTY, LIMIT, occupied, targetCell, type Cell } from "@naturalchimie/common/engine/grid.ts";
import { digFloor, findMission, hasBlocks, melt } from "@naturalchimie/common/engine/modes.ts";
import { encodeChoice, encodeDrop, replay, STOP } from "@naturalchimie/common/engine/replay.ts";
import { createRng } from "@naturalchimie/common/engine/rng.ts";
import { gameConfig, places } from "../source/server/src/models/world/places.ts";

const base: GameConfig = {
  chain: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  weights: [18, 18, 18, 18, 12, 8, 7, 5, 4, 1, 1, 0],
  pieces: [{ count: 2, mixed: null, weight: 1 }],
  belt: [],
};
const seed = "00112233445566778899aabbccddeeff";
function setup(changes: Partial<GameConfig>, columns: Cell[][], current: Piece) {
  const game = new Game({ ...base, ...changes }, seed);
  game.state.grid.forEach((column, x) => column.forEach((_, y) => (column[y] = columns[x]?.[y] ?? EMPTY)));
  game.state.current = current;
  return game;
}
const modeOf = <T>(game: Game) => game.state.mode as T;

describe("glace", () => {
  it("monte à chaque pièce, redescend à chaque transmutation et finit la partie au-delà de 7", () => {
    expect([0, 1, 3, 4, 7].map(melt)).toEqual([0, 0, 2, 3, 3]);
    const game = setup({ mode: "ice" }, [], [0, 5]);
    game.drop({ col: 0, rotation: 0 });
    expect(modeOf<{ ice: number }>(game).ice).toBe(4);
    game.state.grid[2][0] = game.state.grid[3][0] = 2;
    game.state.current = [2, 7];
    game.drop({ col: 4, rotation: 0 });
    expect(modeOf<{ ice: number }>(game).ice).toBe(3);
    modeOf<{ ice: number }>(game).ice = 7;
    game.state.current = [6, 7];
    game.drop({ col: 0, rotation: 0 });
    expect(game.state.over).toBe(true);
  });

  it("ne compte pas un objet lâché seul", () => {
    const game = setup({ mode: "ice" }, [], ["Neutral"]);
    game.drop({ col: 0, rotation: 0 });
    expect(modeOf<{ ice: number }>(game).ice).toBe(3);
  });
});

describe("vent", () => {
  it("choisit la case du résultat", () => {
    const cells = [{ x: 1, y: 0 }, { x: 2, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 1 }];
    expect(targetCell(cells)).toEqual({ x: 1, y: 0 });
    expect(targetCell(cells, "bottomRight")).toEqual({ x: 2, y: 0 });
    expect(targetCell(cells, "topLeft")).toEqual({ x: 1, y: 1 });
    expect(targetCell(cells, "topRight")).toEqual({ x: 2, y: 1 });
    const game = setup({ mode: "wind" }, [[0]], [0, 0]);
    modeOf<{ corner: string }>(game).corner = "bottomRight";
    game.drop({ col: 1, rotation: 0 });
    expect(game.state.grid[2][0]).toBe(1);
  });
});

describe("fouilles", () => {
  it("commence avec des blocs, sans dépasser la limite, à tous les étages", () => {
    for (let floor = 0; floor < 20; floor++) {
      for (let n = 0; n < 30; n++) {
        const cells = digFloor({ mode: "dig", floor, hits: 0, found: 0 }, createRng((floor * 100 + n + 1).toString(16).padStart(32, "7")));
        expect(cells.length).toBeGreaterThan(0);
        expect(Math.max(...cells.map((c) => c.y))).toBeLessThan(LIMIT);
      }
    }
  });

  it("compte 100 points par bloc touché et descend quand il n'en reste plus", () => {
    const game = setup({ mode: "dig" }, [["Block(2)", 0], ["DigReward(Elt(3))"]], [0, 0]);
    game.state.grid[2][0] = 5;
    game.drop({ col: 1, rotation: 0 }); // three 0s above the block, the find and the 5
    expect(game.state.grid[0][0]).toBe("Block(1)");
    expect(game.state.rewards).toEqual({ "Elt(3)": 1 });
    expect(game.state.score).toBe(100);

    game.state.grid[0][0] = "Block(1)";
    game.state.grid[0][1] = 0;
    game.state.grid[1][0] = 0;
    game.state.current = [0, 7];
    game.state.level = 6;
    game.state.best = 6;
    game.drop({ col: 1, rotation: 3 });
    expect(game.state.score).toBe(200);
    expect(modeOf<{ floor: number }>(game).floor).toBe(1);
    expect(game.state.level).toBe(3);
    expect(game.state.best).toBe(6);
    expect(hasBlocks(game.state.grid)).toBe(true);
    expect(occupied(game.state.grid).every((c) => typeof c.cell === "string")).toBe(true);
  });
});

describe("missions", () => {
  it("trouve les éléments demandés dans n'importe quelle disposition", () => {
    const game = setup({ mode: "mission" }, [[4, 2], [3], [2]], [0, 0]);
    expect(findMission(game.state.grid, [2, 3, 4])).toHaveLength(3);
    expect(findMission(game.state.grid, [2, 2, 4])).toBeNull();
    expect(findMission(game.state.grid, [4, 4, 3])).toBeNull();
  });

  it("transforme la mission réussie en bloc et en propose une autre", () => {
    const game = setup({ mode: "mission" }, [[4]], [3, 2]);
    Object.assign(modeOf<object>(game), { wanted: [2, 3, 4], turns: 5 });
    game.drop({ col: 1, rotation: 0 });
    expect(game.state.grid[0][0]).toMatch(/^Block\([23]\)$/);
    expect(modeOf<{ done: number }>(game).done).toBe(1);
  });

  it("fait pleuvoir des éléments quand le temps est écoulé", () => {
    const game = setup({ mode: "mission" }, [], [6, 7]);
    Object.assign(modeOf<object>(game), { wanted: [0, 0, 1], turns: 1 });
    game.drop({ col: 0, rotation: 0 });
    expect(modeOf<{ turns: number }>(game).turns).toBe(0);
    expect(occupied(game.state.grid)).toHaveLength(2);
    game.state.current = [6, 7];
    const steps = game.drop({ col: 3, rotation: 0 });
    const rain = steps.find((s) => s.type === "artefact")!;
    expect(rain).toMatchObject({ added: { length: 6 } });
    expect(modeOf<{ done: number; turns: number }>(game)).toMatchObject({ done: 1 });
    expect(modeOf<{ turns: number }>(game).turns).toBeGreaterThan(3);
  });
});

describe("objectifs", () => {
  it("permet de s'arrêter seulement une fois l'objectif atteint", () => {
    const game = setup({ goal: { type: "create", items: { "Elt(1)": 1 } } }, [[0]], [0, 0]);
    expect(game.canStop).toBe(false);
    expect(() => game.stop()).toThrow();
    game.drop({ col: 1, rotation: 0 });
    expect(game.canStop).toBe(true);
    game.stop();
    expect(game.state.over).toBe(true);
    expect(new Game(base, seed).canStop).toBe(false);
  });

  it("met de côté les blocs comptés, même détruits par un objet", () => {
    const game = setup({ goal: { type: "collect", items: { "CountBlock(1)": 2 } } }, [[0, "CountBlock(4)"], [], ["CountBlock(1)"]], ["Dynamit(2)"]);
    game.drop({ col: 0, rotation: 0 });
    expect(game.state.rewards).toEqual({ "CountBlock(1)": 1 });
    game.state.grid[1][0] = 0;
    game.state.current = [0, 0];
    game.drop({ col: 0, rotation: 1 });
    expect(game.state.rewards).toEqual({ "CountBlock(1)": 2 });
    expect(game.canStop).toBe(true);
  });

  it("commence avec la grille demandée", () => {
    const game = new Game({ ...base, grid: [{ x: 2, y: 0, cell: "Block(3)" }] }, seed);
    expect(occupied(game.state.grid)).toEqual([{ x: 2, y: 0, cell: "Block(3)" }]);
  });
});

describe("parties complètes dans les lieux spéciaux", () => {
  it.each(places.filter((p) => p.game.mode !== "dft").map((p) => p.id))("%s : se rejoue à l'identique", (place) => {
    for (let n = 1; n <= 40; n++) {
      const config = gameConfig(place, []);
      const seedHex = n.toString(16).padStart(32, "3");
      const game = new Game(config, seedHex);
      let actions = "";
      for (let i = 0; !game.state.over && i < 5000; i++) {
        const { choice, current } = game.state;
        if (choice) {
          game.choose(choice.options[0]);
          actions += encodeChoice(choice.options[0]);
          continue;
        }
        const rotation = current.length === 1 ? 0 : (i * n) % 4;
        const drop = { rotation, col: (i * 5 + n) % (maxCol(current, rotation) + 1) };
        game.drop(drop);
        actions += encodeDrop(drop);
      }
      expect(game.state.over).toBe(true);
      const copy = replay(config, seedHex, actions);
      expect(copy.state).toEqual(game.state);
      expect(() => replay(config, seedHex, actions + STOP)).toThrow();
    }
  });
});
