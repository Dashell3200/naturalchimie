import { Game, maxCol, WIDTH, type Drop, type GameConfig } from "./game.ts";

/** Un coup tient en une lettre, de A à X : rotation × 6 + colonne. */
export const encodeDrop = ({ col, rotation }: Drop) => String.fromCharCode(65 + rotation * WIDTH + col);

export function decodeDrop(letter: string): Drop {
  const n = letter.charCodeAt(0) - 65;
  const drop = { col: n % WIDTH, rotation: Math.floor(n / WIDTH) };
  if (!(n >= 0 && n < WIDTH * 4) || drop.col > maxCol(drop.rotation)) throw new Error("coup invalide");
  return drop;
}

/** Rejoue une partie depuis le début. Lève une erreur si un coup est interdit. */
export function replay(config: GameConfig, seed: string, drops: string): Game {
  const game = new Game(config, seed);
  for (const letter of drops) game.drop(decodeDrop(letter));
  return game;
}
