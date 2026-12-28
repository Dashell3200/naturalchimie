import { Game, maxCol, type GameConfig } from "@naturalchimie/common/engine/game.ts";
import { sceneView } from "../components/Stage.tsx";
import { Board } from "./board.ts";
import { bestDrop } from "./demoMoves.ts";

const CONFIG: GameConfig = {
  chain: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  weights: [18, 18, 18, 18, 12, 8, 7, 5, 4, 1, 1, 0],
  pieces: [{ weight: 1, count: 2, mixed: null }],
  belt: [],
};

/** Plays by itself in `host`, and starts again when the play is lost. Returns what is needed to stop it. */
export function playDemo(host: HTMLElement, place: string): () => void {
  let board: Board | null = null;
  let timer = 0;
  const wait = (ms: number, next: () => void) => { timer = window.setTimeout(next, ms); };
  const start = () => {
    board?.destroy();
    const game = new Game(CONFIG, Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join(""));
    const current = new Board(game, () => {}, (settled) => {
      if (!settled) return;
      if (game.state.over) return wait(2500, start);
      const drop = bestDrop(game);
      const at = { col: Math.min(2, maxCol(game.state.current, 0)), rotation: 0 };
      const step = () => {
        if (at.rotation !== drop.rotation) at.rotation++;
        else if (at.col !== drop.col) at.col += Math.sign(drop.col - at.col);
        else return void current.drop();
        at.col = Math.min(at.col, maxCol(game.state.current, at.rotation));
        current.aim(at);
        wait(170, step);
      };
      wait(500, step);
    }, { scene: sceneView(place), bare: true });
    board = current;
    // If display is not possible, the home page simply keeps its scenery.
    current.mount(host).catch(() => {});
  };
  start();
  return () => {
    clearTimeout(timer);
    board?.destroy();
  };
}
