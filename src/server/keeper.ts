/** Le gardien des chaudrons : qui est de garde, et ce qu'il dit d'une recette. */
import { randomInt } from "node:crypto";
import type { CauldronOutcome } from "./alchemy.ts";
import { faceOf } from "./dialogData.ts";
import { readData } from "./items.ts";
import { isKeeperAway, type Player } from "./wallet.ts";

type Remark = { text: string; frame: string; effect?: string; category?: string };
type Keeper = { id: string; look: string; forbidden: Remark; fail: Remark; luck: Remark; goOut: Remark[]; success: Remark[] };
export const keepers = readData<Keeper[]>("keepers");

const CAULDRON_PLACE = "gucaul";
/** Le nouveau suit sa première leçon avec un gardien qui n'est là que pour lui. */
const LESSON_QUEST = "grim";
const LESSON_KEEPER = "tuto";
const SHIFTS = ["g1", "g2", "g3", "g4"];
/** La fréquence d'origine n'est pas connue : le gardien commente une recette ordinaire sur trois. */
const REMARK_ODDS = 3;

/** Les gardiens se relaient à 5 h, 11 h, 17 h et 23 h, heure de Paris. Aucun n'est là si une recette l'a fait fuir. */
export function keeperOnDuty(player: Player, quest: string | null, now = new Date()): Keeper | null {
  if (player.place_id !== CAULDRON_PLACE) return null;
  const byId = (id: string) => keepers.find((k) => k.id === id)!;
  if (quest === LESSON_QUEST) return byId(LESSON_KEEPER);
  if (isKeeperAway(player)) return null;
  const hour = Number(now.toLocaleTimeString("en-GB", { timeZone: "Europe/Paris", hour: "2-digit" }).slice(0, 2));
  return byId(SHIFTS[Math.floor(((hour + 19) % 24) / 6)]);
}

export const keeperFace = (keeper: Keeper | null) => keeper && faceOf(keeper.look);

/** Ce que le gardien lance après une transmutation, avec son expression. */
export function remarkOn(keeper: Keeper | null, outcome: CauldronOutcome, random: (n: number) => number = randomInt): { text: string; face: string | null } | null {
  if (!keeper) return null;
  const say = (remark: Remark | undefined) => remark && { text: remark.text, face: faceOf(keeper.look, remark.frame) };
  const chosen = () => {
    if (!outcome.success) return random(REMARK_ODDS) === 0 ? keeper.fail : undefined;
    if (outcome.confiscated) return keeper.forbidden;
    if (outcome.result.type === "keeper") return keeper.goOut.find((r) => r.effect === outcome.result.detail);
    if (!outcome.wasKnown) return keeper.luck;
    const fitting = keeper.success.filter((r) => !r.category || r.category === outcome.category);
    return fitting.length && random(REMARK_ODDS) === 0 ? fitting[random(fitting.length)] : undefined;
  };
  return say(chosen()) ?? null;
}
