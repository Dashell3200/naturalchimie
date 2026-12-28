import { Game, type Drop, type GameConfig, type Step } from "./game.ts";
import { WIDTH } from "./grid.ts";

/** Une action tient en un caractère : A à X pour un lâcher, un signe de `CHOICES` pour un choix, 1 à 4 pour un objet de la ceinture, ! pour s'arrêter une fois l'objectif atteint. */
export const encodeDrop = ({ col, rotation }: Drop) => String.fromCharCode(65 + rotation * WIDTH + col);
/** Signes des choix, assez nombreux pour désigner chaque case du tableau. */
const CHOICES = "abcdefghijklmnopqrstuvwxyz056789*+,-./:;=?";
/** Suite d'actions envoyée en une fois. */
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

/** Rejoue une partie depuis le début. Lève une erreur si une action est interdite. */
export function replay(config: GameConfig, seed: string, actions: string): Game {
  const game = new Game(config, seed);
  for (const action of actions) playAction(game, action);
  return game;
}
