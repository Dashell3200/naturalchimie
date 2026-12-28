import { randomInt } from "node:crypto";
import { promisify } from "node:util";
import { gzip } from "node:zlib";
import type { School } from "@naturalchimie/common/schools.ts";
import { RANK, SCHOOL, START_CHOICES } from "@naturalchimie/common/avatarParts.ts";
import { pick } from "../../core/random.ts";
import type { FaceChange } from "../world/recipes.ts";

export const randomFace = () => START_CHOICES.map((n) => (n ? randomInt(n) : 0));

// Special recipe codes: gender swap, then character change.
const SWAP_GENDER = -1;
const SWAP_FAMILY = -2;

export function changeFace(face: number[], changes: FaceChange[], jokerValue: (part: number) => number): number[] {
  const next = [...face];
  for (const c of changes) {
    if (c.type === "step") {
      next[c.part] = next[c.part] + c.by < 0 ? 99 : next[c.part] + c.by;
    } else if (c.type === "random") {
      const others = Array.from({ length: c.count }, (_, i) => c.from + i).filter((v) => v !== next[c.part]);
      if (others.length) next[c.part] = pick(others);
    } else if (c.part === SWAP_GENDER) {
      if (next[0] < 6) next[0] ^= 1;
    } else if (c.part === SWAP_FAMILY) {
      if (next[0] < 6) next[0] = (next[0] + 2 * (1 + randomInt(2))) % 6;
    } else {
      next[c.part] = c.value + jokerValue(c.part);
    }
  }
  return next;
}

/** SQL: appearance currently worn, metamorphosis included. The snowman (xmav) hides the others. `players` is the table's name in the query. */
export const wornFace = (players: string) =>
  `coalesce((SELECT e.face FROM player_effects e WHERE e.user_id = ${players}.user_id AND e.expires_at > now() ORDER BY e.effect = 'xmav' DESC, e.expires_at DESC LIMIT 1), ${players}.face)`;

/** Numbers of the schools in the original game: they choose the uniform's colors. */
const SCHOOL_COLORS: Record<School, number> = { gu: 0, gm: 1, ap: 2, sk: 3, jz: 4 };
/** First level of each of the six outfits (GRADE_AVATAR, in Data.hx). */
const OUTFIT_GRADES = [0, 4, 8, 11, 13, 15];

/** Appearance to show, with the uniform of the school and level, in the form read by `/api/avatars`. */
export function avatarOf({ face, school, grade }: { face: number[]; school: School; grade: number }): string {
  const shown = [...face];
  shown[SCHOOL] = SCHOOL_COLORS[school];
  shown[RANK] = OUTFIT_GRADES.findLastIndex((from) => grade >= from);
  return shown.join(".");
}

/** First metamorphosed character: courgesprits, snowman, book, ghost, skeleton and fairy. */
export const METAMORPHOSES = 8;
export const compress = promisify(gzip);
