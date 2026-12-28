import { say, type Text } from "@naturalchimie/common/text.ts";
import type { School } from "@naturalchimie/common/schools.ts";
import type { GameConfig, PieceKind } from "@naturalchimie/common/engine/game.ts";
import type { Goal } from "@naturalchimie/common/engine/goals.ts";
import { KNOWN_CHAIN, type Placed } from "@naturalchimie/common/engine/grid.ts";
import type { Mode } from "@naturalchimie/common/engine/modes.ts";
import { isTrue, parseCondition, type Condition, type Facts } from "./conditions.ts";
import { readSharedData } from "./items.ts";

type RawPlace = {
  id: string;
  region: number;
  school: School;
  /** Never opened in the original game, which does not describe it. */
  bare?: boolean;
  position: [number, number];
  event: number;
  condition: string | null;
  closed: { condition: string | null; text: boolean; dialog: string | null }[];
  cauldron: boolean;
  rest: string | null;
  moves: { to: string; road: [number, number][] | null; cost: number; condition: string | null; visible: string | null }[];
  game: { mode: string; chain: number[]; artefacts: string; weightFactors: string | null; belt: boolean };
};

const optional = (source: string | null) => (source ? parseCondition(source) : null);
export const places = readSharedData<RawPlace[]>("places").map((p) => ({
  ...p,
  condition: optional(p.condition),
  closed: p.closed.map((c) => ({ ...c, condition: optional(c.condition) })),
  rest: optional(p.rest),
  moves: p.moves.map((m) => ({ ...m, condition: optional(m.condition), visible: optional(m.visible) })),
}));
export type Place = (typeof places)[number];
const byId = new Map(places.map((p) => [p.id, p]));

/** The open days send newcomers from the Grande Place, without fatigue. */
export const OPEN_DAYS_PLACE = "agoraa";
/** Places that can one day be reached on foot. The archive contains others, which stayed closed to everyone. */
export const openPlaces = (() => {
  const reached = new Set([OPEN_DAYS_PLACE]);
  const isClosedForever = (c: Condition | null) => c !== null && "test" in c && c.test === "disable";
  for (const id of reached) for (const m of byId.get(id)!.moves) if (!isClosedForever(m.condition)) reached.add(m.to);
  return places.filter((p) => reached.has(p.id));
})();

/** To be increased on every rule change. It is only recorded with the play: the engine can only replay the current rules. */
export const RULES_VERSION = 2;

// Values from Data.hx and Game.hx in the archive.
const COMMON_CHAIN = Array.from({ length: KNOWN_CHAIN }, (_, element) => element);
const CHAIN_WEIGHTS = [18, 18, 18, 18, 12, 8, 7, 5, 4, 1, 1, 0];
const PRESETS: Record<string, string> = {
  default: "Elts(2,null):4500;Elts(2,Neutral):500",
  moreneutral: "Elts(2,null):3700;Elts(2,Neutral):1300",
};

/** « default;Dynamit(0):30 » gives the list of pieces and their frequency. */
function parsePieces(source: string): PieceKind[] {
  return source.split(";").flatMap((entry): PieceKind[] => {
    if (PRESETS[entry]) return parsePieces(PRESETS[entry]);
    const [, id, frequency] = /^(.+):(\d+)$/.exec(entry) ?? [];
    if (!id) throw new Error(`invalid piece: ${entry}`);
    const weight = Number(frequency);
    const [, count, mixed] = /^Elts\((\d),(.+)\)$/.exec(id) ?? [];
    return [count ? { count: Number(count), mixed: mixed === "null" ? null : mixed, weight } : { object: id, weight }];
  });
}

export function findPlace(id: string): Place {
  const place = byId.get(id);
  if (!place) throw new Error(`unknown place: ${id}`);
  return place;
}

export const allowsBelt = (id: string) => findPlace(id).game.belt;

/** Says why the place is closed to the player, or null if they can enter. */
export function closedReason(place: Place, facts: Facts): Text | null {
  if (isTrue(place.condition, facts)) return null;
  const index = place.closed.findIndex((c) => c.text && isTrue(c.condition, facts));
  return index < 0 ? say("errors.placeClosed") : say(`places.${place.id}.closed.${index}`);
}

/** Dialogue of whoever greets at the entrance of a closed place: school visits, Labolodun tourists, the Boyau monster. */
export const guideAt = (place: Place, facts: Facts): string | null => place.closed.find((c) => c.dialog && isTrue(c.condition, facts))?.dialog ?? null;

/** Elements won more often in this place: « Elt(3):2 » doubles the chances of element 3. */
export const rewardFactors = (id: string): Record<string, number> =>
  Object.fromEntries((findPlace(id).game.weightFactors ?? "").split(";").filter(Boolean).map((f) => {
    const i = f.lastIndexOf(":");
    return [f.slice(0, i), Number(f.slice(i + 1))];
  }));

/** Changes made to a play by a quest or by a festival. */
export type PlayChanges = {
  pieces?: string;
  /** `all` replaces all the pieces of the place, `default` only the element groups. Otherwise, they are added. */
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
  // Absent fields stay absent: an ordinary play keeps the same configuration as before.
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

for (const p of places) if (!(p.game.mode in MODES)) throw new Error(`unknown mode: ${p.game.mode}`);
