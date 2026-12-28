/** The cauldron keeper: who is on duty, and what they say about a recipe. */
import { say, type Text } from "@naturalchimie/common/text.ts";
import { randomInt } from "node:crypto";
import { CAULDRON_PLACE } from "@naturalchimie/common/landmarks.ts";
import type { Brew, KeeperRemark } from "@naturalchimie/common/contract.ts";
import { parisDay, parisHour, parisInstant } from "../../core/calendar.ts";
import { faceOf } from "../quests/dialogData.ts";
import { readData } from "./items.ts";
import { isKeeperAway, type Player } from "../player/player.ts";

type Remark = { text: Text; frame: string; effect?: string; category?: string };
type Keeper = { id: string; look: string; forbidden: Remark; fail: Remark; luck: Remark; goOut: Remark[]; success: Remark[] };
/** In the data, a remark is without its text. */
type Untold<T> = T extends Remark ? Omit<T, "text"> : T extends Remark[] ? Omit<Remark, "text">[] : T;
export const keepers = readData<{ [K in keyof Keeper]: Untold<Keeper[K]> }[]>("keepers").map((keeper): Keeper => {
  const told = (remark: Omit<Remark, "text">, key: string): Remark => ({ ...remark, text: say(`keepers.${keeper.id}.${key}`) });
  return {
    ...keeper,
    forbidden: told(keeper.forbidden, "forbidden"),
    fail: told(keeper.fail, "fail"),
    luck: told(keeper.luck, "luck"),
    goOut: keeper.goOut.map((remark, i) => told(remark, `goOut.${i}`)),
    success: keeper.success.map((remark, i) => told(remark, `success.${i}`)),
  };
});

/** The newcomer takes their first lesson with a keeper who is there just for them. */
const LESSON_QUEST = "grim";
const LESSON_KEEPER = "tuto";
const SHIFTS = ["g1", "g2", "g3", "g4"];
const FIRST_SHIFT = 5;
const SHIFT_HOURS = 6;
/** The original frequency is unknown: the keeper comments on one ordinary recipe in three. */
const REMARK_ODDS = 3;

/** The keepers take turns at 5 h, 11 h, 17 h and 23 h, Paris time. None is there if a recipe made them flee. */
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

/** What the keeper throws out after a transmutation, with their expression. */
export function remarkOn(keeper: Keeper | null, brew: Brew, random: (n: number) => number = randomInt): KeeperRemark | null {
  if (!keeper) return null;
  const shown = (remark: Remark | undefined) => remark && { text: remark.text, face: faceOf(keeper.look, remark.frame) };
  const chosen = () => {
    if (!brew.success) return random(REMARK_ODDS) === 0 ? keeper.fail : undefined;
    if (brew.confiscated) return keeper.forbidden;
    if (brew.result.type === "keeper") return keeper.goOut.find((r) => r.effect === brew.result.detail);
    if (!brew.wasKnown) return keeper.luck;
    const fitting = keeper.success.filter((r) => !r.category || r.category === brew.category);
    return fitting.length && random(REMARK_ODDS) === 0 ? fitting[random(fitting.length)] : undefined;
  };
  return shown(chosen()) ?? null;
}
