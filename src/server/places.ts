import type { GameConfig, PieceKind } from "../engine/game.ts";
import { isTrue, parseCondition, type Facts } from "./conditions.ts";
import { readData } from "./items.ts";
import type { School } from "./schools.ts";

type RawPlace = {
  id: string;
  name: string;
  region: number;
  school: School;
  description: string;
  position: [number, number];
  condition: string | null;
  closed: { condition: string | null; text: string | null }[];
  cauldron: boolean;
  rest: string | null;
  moves: { to: string; cost: number; condition: string | null; visible: string | null }[];
  game: { mode: string; chain: number[]; artefacts: string; weightFactors: string | null; belt: boolean };
};

const optional = (source: string | null) => (source ? parseCondition(source) : null);
export const places = readData<RawPlace[]>("places").map((p) => ({
  ...p,
  condition: optional(p.condition),
  closed: p.closed.map((c) => ({ ...c, condition: optional(c.condition) })),
  rest: optional(p.rest),
  moves: p.moves.map((m) => ({ ...m, condition: optional(m.condition), visible: optional(m.visible) })),
}));
export type Place = (typeof places)[number];
const byId = new Map(places.map((p) => [p.id, p]));

/** À augmenter à chaque changement de règle : une partie se rejoue avec la version qui l'a créée. */
export const RULES_VERSION = 2;

// Valeurs de Data.hx et Game.hx dans l'archive.
const COMMON_CHAIN = [0, 1, 2, 3, 4, 5, 6, 7];
const CHAIN_WEIGHTS = [18, 18, 18, 18, 12, 8, 7, 5, 4, 1, 1, 0];
const PRESETS: Record<string, string> = {
  default: "Elts(2,null):4500;Elts(2,Neutral):500",
  moreneutral: "Elts(2,null):3700;Elts(2,Neutral):1300",
};

/** « default;Dynamit(0):30 » donne la liste des pièces et leur fréquence. */
export function parsePieces(source: string): PieceKind[] {
  return source.split(";").flatMap((entry): PieceKind[] => {
    if (PRESETS[entry]) return parsePieces(PRESETS[entry]);
    const [, id, frequency] = /^(.+):(\d+)$/.exec(entry) ?? [];
    if (!id) throw new Error(`pièce invalide : ${entry}`);
    const weight = Number(frequency);
    const [, count, mixed] = /^Elts\((\d),(.+)\)$/.exec(id) ?? [];
    return [count ? { count: Number(count), mixed: mixed === "null" ? null : mixed, weight } : { object: id, weight }];
  });
}

export function findPlace(id: string): Place {
  const place = byId.get(id);
  if (!place) throw new Error(`lieu inconnu : ${id}`);
  return place;
}

export const placeName = (id: string) => byId.get(id)?.name ?? id;
export const allowsBelt = (id: string) => findPlace(id).game.belt;

/** Dit pourquoi le lieu est fermé au joueur, ou null s'il peut entrer. */
export function closedReason(place: Place, facts: Facts): string | null {
  if (isTrue(place.condition, facts)) return null;
  return place.closed.find((c) => c.text && isTrue(c.condition, facts))?.text ?? "Ce lieu est fermé.";
}

/** Dit pourquoi on ne peut pas jouer dans ce lieu, ou null si on peut. */
export const playBlocker = (place: Place, facts: Facts) =>
  closedReason(place, facts) ?? (place.game.mode === "dft" ? null : "Ce lieu a un mode de jeu spécial, qui n'est pas encore construit.");

/** Éléments gagnés plus souvent dans ce lieu : « Elt(3):2 » double les chances de l'élément 3. */
export const rewardFactors = (id: string): Record<string, number> =>
  Object.fromEntries((findPlace(id).game.weightFactors ?? "").split(";").filter(Boolean).map((f) => {
    const i = f.lastIndexOf(":");
    return [f.slice(0, i), Number(f.slice(i + 1))];
  }));

export function gameConfig(placeId: string, belt: string[]): GameConfig {
  const { mode, chain, artefacts } = findPlace(placeId).game;
  if (mode !== "dft") throw new Error(`mode non pris en charge : ${mode}`);
  return { chain: [...COMMON_CHAIN, ...chain], weights: CHAIN_WEIGHTS, pieces: parsePieces(artefacts), belt };
}
