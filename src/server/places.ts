import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { GameConfig } from "../engine/game.ts";

type Place = { id: string; name: string; game: { mode: string; chain: number[]; artefacts: string } };

const places: Place[] = JSON.parse(readFileSync(join(import.meta.dirname, "../data/places.json"), "utf8"));
const byId = new Map(places.map((p) => [p.id, p]));

/** À augmenter à chaque changement de règle : une partie se rejoue avec la version qui l'a créée. */
export const RULES_VERSION = 1;

// Valeurs de Data.hx et Game.hx dans l'archive.
const COMMON_CHAIN = [0, 1, 2, 3, 4, 5, 6, 7];
const CHAIN_WEIGHTS = [18, 18, 18, 18, 12, 8, 7, 5, 4, 1, 1, 0];
const DEFAULT_PIECES = [
  { neutral: false, weight: 4500 },
  { neutral: true, weight: 500 },
];

export function placeName(id: string): string {
  return byId.get(id)?.name ?? id;
}

/** Étape 1 : mode normal et pièces de base. Les artefacts du lieu arrivent à l'étape 2. */
export function gameConfig(placeId: string): GameConfig {
  const place = byId.get(placeId);
  if (!place) throw new Error(`lieu inconnu : ${placeId}`);
  if (place.game.mode !== "dft") throw new Error(`mode non pris en charge : ${place.game.mode}`);
  return { chain: [...COMMON_CHAIN, ...place.game.chain], weights: CHAIN_WEIGHTS, pieces: DEFAULT_PIECES };
}
