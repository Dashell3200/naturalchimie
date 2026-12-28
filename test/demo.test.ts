import { expect, it } from "vitest";
import { bestDrop } from "../source/client/src/game/demoMoves.ts";
import { Game, type GameConfig } from "@naturalchimie/common/engine/game.ts";

const CONFIG: GameConfig = { chain: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], weights: [18, 18, 18, 18, 12, 8, 7, 5, 4, 1, 1, 0], pieces: [{ weight: 1, count: 2, mixed: null }], belt: [] };

it("la démonstration transmute et tient assez longtemps pour être regardée", () => {
  for (let i = 0; i < 20; i++) {
    const game = new Game(CONFIG, i.toString(16).padStart(32, "a"));
    let turns = 0;
    while (!game.state.over && turns < 200) { game.drop(bestDrop(game)); turns++; }
    expect(turns).toBeGreaterThan(20);
    expect(game.state.level).toBeGreaterThan(3);
  }
});
