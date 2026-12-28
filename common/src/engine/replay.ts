import { Game, type Drop, type GameConfig, type Step } from "./game.ts";
import { WIDTH } from "./grid.ts";

/** An action takes one character: A to X for a drop, a sign of `CHOICES` for a choice, 1 to 4 for a belt item, ! to stop once the goal is reached. */
export const encodeDrop = ({ col, rotation }: Drop) => String.fromCharCode(65 + rotation * WIDTH + col);
/** Choice signs, numerous enough to designate every cell of the board. */
const CHOICES = "abcdefghijklmnopqrstuvwxyz056789*+,-./:;=?";
/** Sequence of actions sent in one go. */
export const MAX_BATCH = 500;
export const ACTIONS = new RegExp(`^[A-X1-4!a-z05-9*+,\\-./:;=?]{1,${MAX_BATCH}}$`);
export const encodeChoice = (option: number) => CHOICES[option];
export const STOP = "!";
export const encodeUse = (slot: number) => String(slot + 1);

export function playAction(game: Game, action: string): Step[] {
  if (action === STOP) {
    game.stop();
    return [];
  }
  const drop = action.charCodeAt(0) - 65;
  if (drop >= 0 && drop < WIDTH * 4) return game.drop({ col: drop % WIDTH, rotation: Math.floor(drop / WIDTH) });
  const option = CHOICES.indexOf(action);
  if (option >= 0) return game.choose(option);
  if (!/^[1-4]$/.test(action)) throw new Error("action invalide");
  game.use(Number(action) - 1);
  return [];
}

/** Replays a play from the start. Throws an error if an action is forbidden. */
export function replay(config: GameConfig, seed: string, actions: string): Game {
  const game = new Game(config, seed);
  for (const action of actions) playAction(game, action);
  return game;
}
