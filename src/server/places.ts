import type { School } from "../schoolNames.ts";
import type { GameConfig, PieceKind } from "../engine/game.ts";
import type { Goal } from "../engine/goals.ts";
import type { Placed } from "../engine/grid.ts";
import type { Mode } from "../engine/modes.ts";
import { isTrue, parseCondition, type Condition, type Facts } from "./conditions.ts";
import { readData } from "./items.ts";

type RawPlace = {
  id: string;
  name: string;
  region: number;
  school: School;
  description: string;
  position: [number, number];
  event: number;
  condition: string | null;
  closed: { condition: string | null; text: string | null; dialog: string | null }[];
  cauldron: boolean;
  rest: string | null;
  moves: { to: string; road: [number, number][] | null; cost: number; condition: string | null; visible: string | null }[];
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

/** Les portes ouvertes envoient les nouveaux depuis la Grande Place, sans fatigue. */
export const OPEN_DAYS_PLACE = "agoraa";
/** Lieux qu'on peut un jour atteindre à pied. L'archive en contient d'autres, restés fermés à tous. */
export const openPlaces = (() => {
  const reached = new Set([OPEN_DAYS_PLACE]);
  const isClosedForever = (c: Condition | null) => c !== null && "test" in c && c.test === "disable";
  for (const id of reached) for (const m of byId.get(id)!.moves) if (!isClosedForever(m.condition)) reached.add(m.to);
  return places.filter((p) => reached.has(p.id));
})();

/** À augmenter à chaque changement de règle. Elle est seulement notée avec la partie : le moteur ne sait rejouer que les règles actuelles. */
export const RULES_VERSION = 2;

// Valeurs de Data.hx et Game.hx dans l'archive.
const COMMON_CHAIN = [0, 1, 2, 3, 4, 5, 6, 7];
const CHAIN_WEIGHTS = [18, 18, 18, 18, 12, 8, 7, 5, 4, 1, 1, 0];
const PRESETS: Record<string, string> = {
  default: "Elts(2,null):4500;Elts(2,Neutral):500",
  moreneutral: "Elts(2,null):3700;Elts(2,Neutral):1300",
};

/** « default;Dynamit(0):30 » donne la liste des pièces et leur fréquence. */
function parsePieces(source: string): PieceKind[] {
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

/** Dialogue de celui qui reçoit à l'entrée d'un lieu fermé : visites des écoles, touristes du Labolodun, monstre du Boyau. */
export const guideAt = (place: Place, facts: Facts): string | null => place.closed.find((c) => c.dialog && isTrue(c.condition, facts))?.dialog ?? null;

/** Éléments gagnés plus souvent dans ce lieu : « Elt(3):2 » double les chances de l'élément 3. */
export const rewardFactors = (id: string): Record<string, number> =>
  Object.fromEntries((findPlace(id).game.weightFactors ?? "").split(";").filter(Boolean).map((f) => {
    const i = f.lastIndexOf(":");
    return [f.slice(0, i), Number(f.slice(i + 1))];
  }));

/** Changements apportés à une partie par une quête ou par une fête. */
export type PlayChanges = {
  pieces?: string;
  /** `all` remplace toutes les pièces du lieu, `default` seulement les groupes d'éléments. Sinon, elles s'ajoutent. */
  replaces?: "all" | "default";
  belt?: boolean;
  lentBelt?: string[];
  grid?: Placed[];
};

function changedPieces(pieces: PieceKind[], { pieces: source, replaces }: PlayChanges): PieceKind[] {
  if (!source) return pieces;
  const added = parsePieces(source);
  if (replaces === "all") return added;
  return [...(replaces === "default" ? pieces.filter((p) => "object" in p) : pieces), ...added];
}

const MODES: Record<string, Mode | undefined> = { dft: undefined, ice: "ice", wind: "wind", dig: "dig", mission: "mission" };

export function gameConfig(placeId: string, belt: string[], changes: PlayChanges[] = [], goal?: Goal): GameConfig {
  const { mode, chain, artefacts } = findPlace(placeId).game;
  const last = <K extends keyof PlayChanges>(key: K) => changes.findLast((c) => c[key] !== undefined)?.[key];
  const lentBelt = last("lentBelt");
  // Les champs absents le restent : une partie ordinaire garde la même configuration qu'avant.
  return JSON.parse(JSON.stringify({
    chain: [...COMMON_CHAIN, ...chain],
    weights: CHAIN_WEIGHTS,
    pieces: changes.reduce(changedPieces, parsePieces(artefacts)),
    belt: lentBelt ?? belt,
    lentBelt: lentBelt && true,
    mode: MODES[mode],
    grid: last("grid"),
    goal,
  }));
}

for (const p of places) if (!(p.game.mode in MODES)) throw new Error(`mode inconnu : ${p.game.mode}`);
