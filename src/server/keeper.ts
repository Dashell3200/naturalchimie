/** Le gardien des chaudrons : qui est de garde, et ce qu'il dit d'une recette. */
import { randomInt } from "node:crypto";
import { CAULDRON_PLACE } from "../landmarks.ts";
import type { Brew, KeeperRemark } from "../contract.ts";
import { parisDay, parisHour, parisInstant } from "./calendar.ts";
import { faceOf } from "./dialogData.ts";
import { readData } from "./items.ts";
import { isKeeperAway, type Player } from "./player.ts";

type Remark = { text: string; frame: string; effect?: string; category?: string };
type Keeper = { id: string; look: string; forbidden: Remark; fail: Remark; luck: Remark; goOut: Remark[]; success: Remark[] };
export const keepers = readData<Keeper[]>("keepers");

/** Le nouveau suit sa première leçon avec un gardien qui n'est là que pour lui. */
const LESSON_QUEST = "grim";
const LESSON_KEEPER = "tuto";
const SHIFTS = ["g1", "g2", "g3", "g4"];
const FIRST_SHIFT = 5;
const SHIFT_HOURS = 6;
/** La fréquence d'origine n'est pas connue : le gardien commente une recette ordinaire sur trois. */
const REMARK_ODDS = 3;

/** Les gardiens se relaient à 5 h, 11 h, 17 h et 23 h, heure de Paris. Aucun n'est là si une recette l'a fait fuir. */
export function keeperOnDuty(player: Player, quest: string | null, now = new Date()): Keeper | null {
  if (player.place_id !== CAULDRON_PLACE) return null;
  const byId = (id: string) => keepers.find((k) => k.id === id)!;
  if (quest === LESSON_QUEST) return byId(LESSON_KEEPER);
  if (isKeeperAway(player)) return null;
  return byId(SHIFTS[Math.floor(((parisHour(now) + 24 - FIRST_SHIFT) % 24) / SHIFT_HOURS)]);
}

/** When the next keeper takes over. */
export function nextShift(now = new Date()): Date {
  const starts = Array.from({ length: SHIFTS.length + 1 }, (_, i) => parisInstant(parisDay(now), FIRST_SHIFT + i * SHIFT_HOURS));
  return starts.find((start) => start > now)!;
}

export const keeperFace = (keeper: Keeper | null) => keeper && faceOf(keeper.look);

/** Ce que le gardien lance après une transmutation, avec son expression. */
export function remarkOn(keeper: Keeper | null, brew: Brew, random: (n: number) => number = randomInt): KeeperRemark | null {
  if (!keeper) return null;
  const say = (remark: Remark | undefined) => remark && { text: remark.text, face: faceOf(keeper.look, remark.frame) };
  const chosen = () => {
    if (!brew.success) return random(REMARK_ODDS) === 0 ? keeper.fail : undefined;
    if (brew.confiscated) return keeper.forbidden;
    if (brew.result.type === "keeper") return keeper.goOut.find((r) => r.effect === brew.result.detail);
    if (!brew.wasKnown) return keeper.luck;
    const fitting = keeper.success.filter((r) => !r.category || r.category === brew.category);
    return fitting.length && random(REMARK_ODDS) === 0 ? fitting[random(fitting.length)] : undefined;
  };
  return say(chosen()) ?? null;
}
